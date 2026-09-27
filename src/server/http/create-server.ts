import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import * as fs from "node:fs";

export type ReadinessCheck = {
  name: string;
  status: "ready" | "degraded";
  message: string;
};

export type Readiness = {
  overall: "ready" | "degraded";
  checkedAt: string;
  checks: ReadinessCheck[];
};

export type HttpConfig = {
  allowedOrigins: string[];
  staticRoot?: string;
};

export type ReadinessProvider = () => Promise<Readiness>;

const isLoopbackHost = (host: string | undefined): boolean => {
  if (!host) return false;
  const hostname = host.startsWith("[")
    ? host.slice(1, host.indexOf("]"))
    : host.split(":", 1)[0];
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
};

const isLocalRequest = (request: FastifyRequest, allowedOrigins: string[]): boolean => {
  if (!isLoopbackHost(request.headers.host)) return false;

  const origin = request.headers.origin;
  return origin === undefined || allowedOrigins.includes(origin);
};

export const createServer = async (
  config: HttpConfig,
  readiness: ReadinessProvider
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

  if (config.staticRoot && fs.existsSync(config.staticRoot)) {
    await app.register(fastifyStatic, {
      root: config.staticRoot,
      prefix: "/",
    });
  }

  return app;
};
