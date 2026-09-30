import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import * as fs from "node:fs";
import type { Readiness } from "../../modules/local-operations/readiness.js";
import type { Catalog } from "../../modules/catalog/read-catalog.js";
import type { FixturePreview } from "../../modules/catalog/read-fixture-preview.js";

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

export const createServer = async (
  config: HttpConfig,
  readiness: ReadinessProvider,
  catalog?: Catalog,
  fixturePreview?: FixturePreview
): Promise<FastifyInstance> => {
  const app = Fastify({ logger: false });

  app.addHook("onRequest", async (request, reply) => {
    if (!isLocalRequest(request, config.allowedOrigins)) {
      return reply.code(403).send({ error: "Local access only" });
    }
  });

  app.get("/api/readiness", async (_request, reply) => {
    const result = await readiness();
    return reply.code(result.overall === "ready" ? 200 : 503).send(result);
  });

  if (catalog) {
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
