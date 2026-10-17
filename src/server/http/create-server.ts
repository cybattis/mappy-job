import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import * as fs from "node:fs";
import type { Readiness } from "../../modules/local-operations/readiness.js";
import type { Catalog } from "../../modules/catalog/read-catalog.js";
import type { FixturePreview } from "../../modules/catalog/read-fixture-preview.js";
import type { createFranceTravailOperations } from "../../modules/local-operations/france-travail-operations.js";
import type { createSearch } from "../../modules/search/search.js";
import { searchRequestSchema } from "../../modules/search/types.js";
import type { listSearchAnchors } from "../../modules/geography/resolve-location.js";
import type { geocodingStatus } from "../../modules/geography/geocode.js";
import type { listPossibleDuplicates, reviewPossibleDuplicate } from "../../modules/grouping/grouping.js";
import type { createSystemOperations } from "../../modules/local-operations/system-operations.js";
import { localChangeSchema, type createLocalChanges } from "../../modules/local-changes/local-changes.js";

export type HttpConfig = {
  allowedOrigins: string[];
  staticRoot?: string;
};

export type ReadinessProvider = () => Promise<Readiness>;

const isLoopbackHost = (host: string | undefined): boolean => {
  if (!host) return false;
  return /^(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?$/.test(host);
};

const isLocalRequest = (request: FastifyRequest, allowedOrigins: string[]): boolean => {
  if (!isLoopbackHost(request.headers.host)) return false;

  const origin = request.headers.origin;
  return origin === undefined || allowedOrigins.includes(origin);
};

const isLocalJsonRequest = (request: FastifyRequest, config: HttpConfig) =>
  request.headers.origin === `http://${request.headers.host}` && config.allowedOrigins.includes(request.headers.origin) &&
  request.headers["content-type"]?.split(";")[0].trim().toLowerCase() === "application/json";

export type DiscoveryOperations = {
  search: ReturnType<typeof createSearch>;
  anchors: (query: string) => ReturnType<typeof listSearchAnchors>;
  geocodingStatus: () => ReturnType<typeof geocodingStatus>;
  possibleDuplicates: (input?: Parameters<typeof listPossibleDuplicates>[1]) => ReturnType<typeof listPossibleDuplicates>;
  reviewDuplicate: (input: Parameters<typeof reviewPossibleDuplicate>[1]) => ReturnType<typeof reviewPossibleDuplicate>;
};

export const createServer = async (
  config: HttpConfig,
  readiness: ReadinessProvider,
  catalog?: Catalog,
  fixturePreview?: FixturePreview,
  sourceOperations?: Pick<ReturnType<typeof createFranceTravailOperations>, "status" | "runNow">,
  discovery?: DiscoveryOperations,
  localChanges?: ReturnType<typeof createLocalChanges>,
  systemOperations?: ReturnType<typeof createSystemOperations>
): Promise<FastifyInstance> => {
  const app = Fastify({ logger: false });
  app.setErrorHandler((_error, _request, reply) => {
    const statusCode = _error !== null && typeof _error === "object" && "statusCode" in _error ? _error.statusCode : undefined;
    const invalidRequest = typeof statusCode === "number" && statusCode >= 400 && statusCode < 500;
    reply.code(invalidRequest ? 400 : 503).send({ error: invalidRequest ? "Invalid local request" : "Local service unavailable" });
  });

  app.addHook("onRequest", async (request, reply) => {
    if (!isLocalRequest(request, config.allowedOrigins)) {
      return reply.code(403).send({ error: "Local access only" });
    }
  });

  app.get("/api/readiness", async (_request, reply) => {
    const result = await readiness();
    return reply.code(result.overall === "ready" ? 200 : 503).send(result);
  });

  if (sourceOperations) {
    app.get("/api/sources/france-travail/status", async (_request, reply) => {
      reply.header("Cache-Control", "no-store");
      return sourceOperations.status();
    });
    app.post<{ Body: { scope?: "complete" | "incremental"; runId?: string } }>("/api/sources/france-travail/run-now", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      // A local form or cross-origin request must never start credentialed work.
      if (!isLocalJsonRequest(request, config))
        return reply.code(403).send({ error: "Local JSON request required" });
      const body = request.body;
      if (body === null || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some((key) => key !== "scope" && key !== "runId") ||
        (body.scope !== undefined && body.scope !== "complete" && body.scope !== "incremental") ||
        (body.runId !== undefined && (typeof body.runId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,239}$/.test(body.runId))))
        return reply.code(400).send({ error: "Invalid Source run request" });
      try { return await sourceOperations.runNow({ ...body, mode: "manual" }); }
      catch (error) {
        const busy = error instanceof Error && (error.message === "FRANCE_TRAVAIL_BUSY" || error.message === "Source busy");
        return reply.code(busy ? 409 : 503).send({ error: busy ? "Source busy" : "Source synchronization unavailable" });
      }
    });
  }

  if (discovery) {
    app.post("/api/search", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      if (!isLocalJsonRequest(request, config)) return reply.code(403).send({ error: "Local JSON request required" });
      const parsed = searchRequestSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: "Invalid search request" });
      try { return await discovery.search.search(parsed.data); }
      catch (error) {
        if (error instanceof RangeError) return reply.code(400).send({ error: error.message });
        throw error;
      }
    });
    app.get("/api/search/categories", async (_request, reply) => {
      reply.header("Cache-Control", "no-store"); return discovery.search.categories();
    });
    app.get<{ Querystring: { q?: string } }>("/api/geography/anchors", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      if (typeof request.query.q !== "string" || request.query.q.length > 100) return reply.code(400).send({ error: "Invalid Search Anchor query" });
      return discovery.anchors(request.query.q);
    });
    app.get("/api/geography/status", async (_request, reply) => {
      reply.header("Cache-Control", "no-store"); return discovery.geocodingStatus();
    });
    app.get<{ Querystring: { limit?: string; cursor?: string } }>("/api/possible-duplicates", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const { limit, cursor } = request.query;
      if (limit !== undefined && (!/^[1-9][0-9]*$/.test(limit) || Number(limit) > 50)) return reply.code(400).send({ error: "Invalid review pagination" });
      try { return await discovery.possibleDuplicates({ limit: limit ? Number(limit) : undefined, cursor }); }
      catch (error) { if (error instanceof RangeError) return reply.code(400).send({ error: "Invalid review pagination" }); throw error; }
    });
    app.post("/api/possible-duplicates/review", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      if (!isLocalJsonRequest(request, config)) return reply.code(403).send({ error: "Local JSON request required" });
      const body = request.body;
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["leftListingId", "rightListingId", "action", "reason"].includes(key)) ||
          !("leftListingId" in body) || !("rightListingId" in body) || !("action" in body) || !("reason" in body) ||
          typeof body.leftListingId !== "string" || typeof body.rightListingId !== "string" || typeof body.reason !== "string" ||
          (body.action !== "merge" && body.action !== "keep-separate")) return reply.code(400).send({ error: "Invalid review request" });
      try { return await discovery.reviewDuplicate({ leftListingId: body.leftListingId, rightListingId: body.rightListingId, action: body.action, reason: body.reason }); }
      catch (error) { if (error instanceof RangeError) return reply.code(400).send({ error: "A valid pair and short reason are required" }); throw error; }
    });
  }

  if(systemOperations){
    app.get("/api/system",async(_request,reply)=>{reply.header("Cache-Control","no-store");return systemOperations.status()});
    app.post("/api/system/actions",async(request,reply)=>{
      reply.header("Cache-Control","no-store");
      if(!isLocalJsonRequest(request,config))return reply.code(403).send({error:"Local JSON request required"});
      try{return await systemOperations.action(request.body)}catch(error){if(error instanceof RangeError)return reply.code(error.message.toLowerCase().includes("busy")?409:400).send({error:error.message});throw error}
    });
  }

  if(localChanges){
    app.get<{Querystring:{cursor?:string;limit?:string}}>("/api/local-changes",async(request,reply)=>{
      reply.header("Cache-Control","no-store");
      const {cursor,limit}=request.query;
      if(limit!==undefined&&!/^[1-9][0-9]?$/.test(limit))return reply.code(400).send({error:"Invalid local-change page"});
      try{return await localChanges.list({cursor,limit:limit===undefined?undefined:Number(limit)})}
      catch(error){if(error instanceof RangeError)return reply.code(400).send({error:error.message});throw error}
    });
    app.post("/api/local-changes",async(request,reply)=>{
      reply.header("Cache-Control","no-store");
      if(!isLocalJsonRequest(request,config))return reply.code(403).send({error:"Local JSON request required"});
      const parsed=localChangeSchema.safeParse(request.body);
      if(!parsed.success)return reply.code(400).send({error:"A listing, supported correction and short reason are required"});
      try{return await localChanges.apply(parsed.data)}catch(error){if(error instanceof RangeError)return reply.code(400).send({error:error.message});throw error}
    });
    app.post<{Params:{id:string}}>("/api/local-changes/:id/reverse",async(request,reply)=>{
      reply.header("Cache-Control","no-store");
      if(!isLocalJsonRequest(request,config))return reply.code(403).send({error:"Local JSON request required"});
      if(!request.body||typeof request.body!=="object"||Array.isArray(request.body)||Object.keys(request.body).length)return reply.code(400).send({error:"Invalid reversal request"});
      try{return await localChanges.reverse(request.params.id)}catch(error){if(error instanceof RangeError)return reply.code(400).send({error:error.message});throw error}
    });
  }

  if (catalog) {
    // The browser opens a stable local path; availability and safe destination are resolved at click time.
    for (const kind of ["apply", "original"] as const) {
    app.get<{Params:{id:string}}>(`/api/listings/:id/${kind}`,async(request,reply)=>{
      reply.header("Cache-Control","no-store").header("Referrer-Policy","no-referrer");
      const destination=await catalog.applicationDestination(request.params.id, kind);
      if(!destination)return reply.code(404).send({error:"Application link is no longer available. Refresh the listing."});
      return reply.code(303).header("Location",destination.url).send();
    });
    }
    app.get<{ Querystring: { limit?: string; cursor?: string } }>("/api/opportunities", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const { limit, cursor } = request.query;
      if ((limit !== undefined && (!/^[1-9][0-9]*$/.test(limit) || Number(limit) > 50)) ||
        (cursor !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor)))
        return reply.code(400).send({ error: "Invalid catalog pagination" });
      try {
        return await catalog.list({ limit: limit === undefined ? undefined : Number(limit), cursor });
      } catch (error) {
        if (error instanceof RangeError) return reply.code(400).send({ error: "Invalid catalog pagination" });
        throw error;
      }
    });
    app.get<{ Params: { id: string } }>("/api/opportunities/:id", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const detail = await catalog.detail(request.params.id);
      return detail ?? reply.code(404).send({ error: "Opportunity not found" });
    });
  }

  if (fixturePreview) {
    app.get("/api/fixture-preview", async (_request, reply) => {
      reply.header("Cache-Control", "no-store");
      return fixturePreview.list();
    });
  }

  if (config.staticRoot && fs.existsSync(config.staticRoot)) {
    await app.register(fastifyStatic, {
      root: config.staticRoot,
      prefix: "/",
    });
  }

  return app;
};
