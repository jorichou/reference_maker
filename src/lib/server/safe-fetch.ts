import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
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
  const url = validateURL(value),
    hostname = url.hostname.replace(/^\[|\]$/g, "");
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
  addresses.sort((a, b) => a.family - b.family);
  signal.throwIfAborted();
  if (!addresses.length || addresses.some((a) => !publicIP(a.address)))
    throw Error("内部ネットワークのURLは取得できません。");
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
        headers: {
          "user-agent": "ReferenceMaker/1.0",
          accept:
            "text/html, application/json, application/xml, text/xml;q=0.9",
          "accept-encoding": "identity",
        },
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
          if (size > 2_000_000) {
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
