import { lookup } from "node:dns/promises";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import type { DestinationDependencies, HeadResponse } from "./check-destination.js";

const TIMEOUT_MS = 5_000;
const transportError = () => new Error("Destination transport failed");

/** Public destination checks use no Source credentials or shared connection pool. */
export function createPinnedDestinationDependencies(options: { signal?: AbortSignal } = {}): DestinationDependencies {
  const { signal } = options;
  const bounded = <T>(start: (resolve: (value: T) => void, reject: () => void) => (() => void) | void): Promise<T> =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(transportError()); return; }
      let cancel: (() => void) | void = undefined;
      let settled = false;
      const finish = (value?: T, failed = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        cancel?.();
        if (failed) reject(transportError()); else resolve(value as T);
      };
      const abort = () => finish(undefined, true);
      const timer = setTimeout(abort, TIMEOUT_MS);
      signal?.addEventListener("abort", abort, { once: true });
      try { cancel = start((value) => finish(value), abort); } catch { abort(); }
      if (settled) cancel?.();
    });
  return {
    resolve: (hostname) => bounded((resolve, reject) => {
      void lookup(hostname, { all: true, verbatim: true }).then((records) => resolve(records.map(({ address }) => address)), reject);
    }),
    head: (request) => {
      const { url, hostname, address } = request;
      const family = isIP(address);
      if (!family || request.redirect !== "manual" || url.protocol !== "https:" || url.hostname !== hostname ||
        url.port || url.username || url.password || url.hash || isIP(hostname) || /[\s\u0000-\u001f\u007f]/.test(hostname)) {
        return Promise.reject(transportError());
      }
      return bounded<HeadResponse>((resolve, reject) => {
        const connectionOptions: RequestOptions & { autoSelectFamily: false } = {
          protocol: "https:", hostname, port: 443, method: "HEAD", path: `${url.pathname}${url.search}`,
          servername: hostname, rejectUnauthorized: true, agent: false, family, autoSelectFamily: false, maxHeaderSize: 8_192,
          headers: { Host: hostname },
          lookup: (_hostname, _options, callback) => callback(null, address, family),
        };
        const connection = httpsRequest(connectionOptions, (response) => {
          const location = response.headers.location;
          // Redirect policy belongs to checkDestination. Never expose malformed header values.
          const safeLocation = typeof location === "string" && location.length <= 2_048 &&
            !/[\u0000-\u0020\u007f\\]/.test(location) ? location : undefined;
          resolve({ status: response.statusCode ?? 0, ...(safeLocation ? { location: safeLocation } : {}) });
          response.destroy();
        });
        connection.once("error", reject);
        connection.end();
        return () => connection.destroy();
      });
    },
  };
}
