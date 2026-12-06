import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

const maxBytes = 2_000_000;
const requestHeaders = {
  "user-agent": "ReferenceMaker/1.0",
  accept: "text/html, application/json, application/xml, text/xml;q=0.9",
  "accept-encoding": "identity",
};

const providerOrigins = new Set([
  "https://api.crossref.org",
  "https://api.datacite.org",
  "https://ndlsearch.ndl.go.jp",
  "https://www.googleapis.com",
  "https://www.jstage.jst.go.jp",
]);

async function publicAddresses(url: URL, signal: AbortSignal) {
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = await Promise.race([
    lookup(hostname, { all: true }),
    new Promise<never>((_, reject) => {
      signal.addEventListener(
        "abort",
        () => reject(Error("取得がタイムアウトしました。")),
        { once: true },
      );
    }),
  ]);
  signal.throwIfAborted();
  if (!addresses.length || addresses.some((a) => !publicIP(a.address)))
    throw Error("内部ネットワークのURLは取得できません。");
  return addresses;
}

async function fetchFromWorker(
  url: URL,
  signal: AbortSignal,
  redirects: number,
) {
  // Production Workers route fetch through the public Internet. The DNS check
  // rejects private/mixed answers but Workers owns the actual connection.
  if (!providerOrigins.has(url.origin)) await publicAddresses(url, signal);
  signal.throwIfAborted();
  const response = await fetch(url.href, {
    signal,
    headers: requestHeaders,
    redirect: "manual",
    cache: "no-store",
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (!location) throw Error("リダイレクト先を取得できませんでした。");
    return safeFetch(new URL(location, url).href, signal, redirects + 1);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw Error(`情報源から取得できませんでした（${response.status}）。`);
  }

  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let body = "";
  let size = 0;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw Error("取得データが2MBを超えています。");
        }
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } finally {
      reader.releaseLock();
    }
  }
  return {
    body,
    url: url.href,
    contentType: response.headers.get("content-type") ?? "",
  };
}

export function publicIP(address: string) {
  try {
    const ip = ipaddr.process(address);
    return ip.range() === "unicast";
  } catch {
    return false;
  }
}
export function validateURL(value: string) {
  const u = new URL(value);
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    (u.port && !["80", "443"].includes(u.port))
  )
    throw Error("このURLは取得できません。");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    (isIP(host) && !publicIP(host))
  )
    throw Error("内部ネットワークのURLは取得できません。");
  return u;
}
export async function safeFetch(
  value: string,
  signal: AbortSignal,
  redirects = 0,
): Promise<{ body: string; url: string; contentType: string }> {
  signal.throwIfAborted();
  if (redirects > 4) throw Error("リダイレクトが多すぎます。");
  const url = validateURL(value);
  if (globalThis.navigator?.userAgent === "Cloudflare-Workers")
    return fetchFromWorker(url, signal, redirects);
  const addresses = await publicAddresses(url, signal);
  addresses.sort((a, b) => a.family - b.family);
  const result = await new Promise<{
    body: string;
    status: number;
    location?: string;
    contentType: string;
  }>((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).get(
      url,
      {
        signal,
        headers: requestHeaders,
        lookup: (_hostname, options, callback) => {
          const selected = addresses[0];
          if (options.all) callback(null, addresses);
          else callback(null, selected.address, selected.family);
        },
      },
      (res) => {
        const status = res.statusCode || 500;
        if (status >= 300 && status < 400) {
          res.resume();
          resolve({
            body: "",
            status,
            location: res.headers.location,
            contentType: "",
          });
          return;
        }
        if (status >= 400) {
          res.resume();
          reject(Error(`情報源から取得できませんでした（${status}）。`));
          return;
        }
        if (
          res.headers["content-encoding"] &&
          res.headers["content-encoding"] !== "identity"
        ) {
          res.destroy();
          reject(Error("圧縮形式に対応していません。"));
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            res.destroy(Error("取得データが2MBを超えています。"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            body: Buffer.concat(chunks).toString("utf8"),
            status,
            contentType: String(res.headers["content-type"] || ""),
          }),
        );
      },
    );
    request.on("error", reject);
  });
  if (result.location)
    return safeFetch(new URL(result.location, url).href, signal, redirects + 1);
  return { body: result.body, url: url.href, contentType: result.contentType };
}
