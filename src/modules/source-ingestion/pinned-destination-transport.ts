import { lookup } from "node:dns/promises";
import { Agent, request as httpsRequest, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { destinationCheckConcurrency, type DestinationDependencies, type HeadResponse } from "./check-destination.js";
import { retryHintSeconds } from "./retry-after.js";

const TIMEOUT_MS = 5_000;
const transportError = () => new Error("Destination transport failed");

class PinnedAgent extends Agent {
  override getName(options: RequestOptions & { pinnedAddress?: string }): string {
    return `${super.getName(options)}:${options.pinnedAddress ?? ""}`;
  }
}

/** Private per-run pool: no Source credentials, cross-host or cross-IP socket reuse. */
export function createPinnedDestinationDependencies(options: { signal?: AbortSignal; concurrency?: number; onCooldown?:(hostname:string,seconds:number)=>Promise<void> } = {}): DestinationDependencies & { close(): void } {
  const concurrency = destinationCheckConcurrency(options.concurrency);
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const agent = new PinnedAgent({ keepAlive: true, maxSockets: concurrency, maxTotalSockets: concurrency,
    maxFreeSockets: concurrency, timeout: TIMEOUT_MS });
  const stop = () => agent.destroy();
  signal.addEventListener("abort", stop, { once: true });
  const cooldown = new Map<string, number>();
  const bounded = <T>(start: (resolve: (value: T) => void, reject: () => void) => (() => void) | void): Promise<T> =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(transportError()); return; }
      let cancel: (() => void) | void = undefined;
      let settled = false;
      let failedOnSettle = false;
      const finish = (value?: T, failed = false) => {
        if (settled) return;
        settled = true;
        failedOnSettle = failed;
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        if (failed) cancel?.();
        if (failed) reject(transportError()); else resolve(value as T);
      };
      const abort = () => finish(undefined, true);
      const timer = setTimeout(abort, TIMEOUT_MS);
      signal?.addEventListener("abort", abort, { once: true });
      try { cancel = start((value) => finish(value), abort); } catch { abort(); }
      if (settled && failedOnSettle) cancel?.();
    });
  return {
    resolve: (hostname) => bounded((resolve, reject) => {
      void lookup(hostname, { all: true, verbatim: true }).then((records) => resolve(records.map(({ address }) => address)), reject);
    }),
    close: () => { controller.abort(); signal.removeEventListener("abort", stop); agent.destroy(); },
    head: async (request) => {
      if (signal.aborted) throw transportError();
      const { url, hostname, address } = request;
      const family = isIP(address);
      if (!family || request.redirect !== "manual" || url.protocol !== "https:" || url.hostname !== hostname ||
        url.port || url.username || url.password || url.hash || isIP(hostname) || /[\s\u0000-\u001f\u007f]/.test(hostname)) {
        return Promise.reject(transportError());
      }
      // Long or unsupported provider delays leave checks pending without sending
      // more requests. Short delays are honored before opening another socket.
      while ((cooldown.get(hostname) ?? 0) > Date.now()) {
        const remaining = cooldown.get(hostname)! - Date.now();
        if (remaining > 2_000) return { status: 429 };
        try { await delay(remaining, undefined, { signal }); } catch { throw transportError(); }
      }
      if (signal.aborted) throw transportError();
      return bounded<HeadResponse>((resolve, reject) => {
        const connectionOptions: RequestOptions & { autoSelectFamily: false; pinnedAddress: string } = {
          protocol: "https:", hostname, port: 443, method: "HEAD", path: `${url.pathname}${url.search}`,
          servername: hostname, rejectUnauthorized: true, agent, pinnedAddress: address, family, autoSelectFamily: false, maxHeaderSize: 8_192,
          headers: { Host: hostname },
          lookup: (_hostname, _options, callback) => callback(null, address, family),
        };
        const connection = httpsRequest(connectionOptions, (response) => {
          const location = response.headers.location;
          // Redirect policy belongs to checkDestination. Never expose malformed header values.
          const safeLocation = typeof location === "string" && location.length <= 2_048 &&
            !/[\u0000-\u0020\u007f\\]/.test(location) ? location : undefined;
          let saveCooldown:Promise<void>|undefined;
          if (response.statusCode === 429) {
            const raw = response.headers["retry-after"];
            const seconds = retryHintSeconds(typeof raw === "string" ? raw : null) ?? 1;
            cooldown.set(hostname, Math.max(cooldown.get(hostname) ?? 0, Date.now() + Math.max(1, seconds) * 1_000));
            saveCooldown=options.onCooldown?.(hostname,seconds);
            void saveCooldown?.catch(()=>undefined);
          }
          response.once("error", reject);
          response.once("aborted", reject);
          response.once("end", () => {void Promise.resolve(saveCooldown).then(()=>resolve({ status: response.statusCode ?? 0, ...(safeLocation ? { location: safeLocation } : {}) }),reject)});
          response.resume();
        });
        connection.once("error", reject);
        connection.end();
        return () => connection.destroy();
      });
    },
  };
}
