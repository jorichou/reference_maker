import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  addresses: [{ address: "8.8.8.8", family: 4 }],
  status: 200,
  location: "",
  body: "hello",
  encoding: "identity",
  connected: "",
}));
vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => state.addresses),
}));
vi.mock("node:https", () => ({
  default: {
    get: vi.fn((_url, options, onResponse) => {
      const req = new EventEmitter();
      queueMicrotask(() => {
        options.lookup(
          "example.org",
          { all: false },
          (_error: unknown, address: string) => {
            state.connected = address;
          },
        );
        const res = Object.assign(new EventEmitter(), {
          statusCode: state.status,
          headers: {
            location: state.location,
            "content-type": "text/html",
            "content-encoding": state.encoding,
          },
          resume: () => {},
          destroy(this: EventEmitter, error?: Error) {
            if (error) this.emit("error", error);
          },
        });
        onResponse(res);
        res.emit("data", Buffer.from(state.body));
        res.emit("end");
      });
      return req;
    }),
  },
}));
import { safeFetch } from "../src/lib/server/safe-fetch";
beforeEach(() => {
  Object.assign(state, {
    addresses: [{ address: "8.8.8.8", family: 4 }],
    status: 200,
    location: "",
    body: "hello",
    encoding: "identity",
    connected: "",
  });
});
it("pins the connection to the validated IP", async () => {
  expect(
    (await safeFetch("https://example.org", AbortSignal.timeout(1000))).body,
  ).toBe("hello");
  expect(state.connected).toBe("8.8.8.8");
});
it("rejects an internal redirect before connecting", async () => {
  state.status = 302;
  state.location = "http://127.0.0.1/admin";
  await expect(
    safeFetch("https://example.org", AbortSignal.timeout(1000)),
  ).rejects.toThrow("内部ネットワーク");
});
it("rejects mixed public/private DNS answers", async () => {
  state.addresses.push({ address: "192.168.1.1", family: 4 });
  await expect(
    safeFetch("https://example.org", AbortSignal.timeout(1000)),
  ).rejects.toThrow("内部ネットワーク");
  expect(state.connected).toBe("");
});
it("rejects oversized and compressed responses", async () => {
  state.body = "x".repeat(2000001);
  await expect(
    safeFetch("https://example.org", AbortSignal.timeout(1000)),
  ).rejects.toThrow("2MB");
  state.body = "x";
  state.encoding = "gzip";
  await expect(
    safeFetch("https://example.org", AbortSignal.timeout(1000)),
  ).rejects.toThrow("圧縮");
});
it("honors cancellation", async () => {
  await expect(
    safeFetch("https://example.org", AbortSignal.abort()),
  ).rejects.toThrow();
});

describe("Cloudflare Workers", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("uses standard fetch for known providers without the Node HTTP client", async () => {
    const url = "https://api.crossref.org/works/example";
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('{"ok":true}', {
        headers: { "content-type": "application/json" },
      }),
    );
    const signal = AbortSignal.timeout(1000);
    await expect(safeFetch(url, signal)).resolves.toEqual({
      body: '{"ok":true}',
      url,
      contentType: "application/json",
    });
    expect(fetch).toHaveBeenCalledWith(
      url,
      expect.objectContaining({
        redirect: "manual",
        signal,
      }),
    );
    expect(state.connected).toBe("");
  });

  it("rejects arbitrary hosts resolving to non-public addresses", async () => {
    state.addresses.push({ address: "192.168.1.1", family: 4 });
    await expect(
      safeFetch("https://example.org", AbortSignal.timeout(1000)),
    ).rejects.toThrow("内部ネットワーク");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("revalidates redirect destinations", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.redirect("http://127.0.0.1/private"),
    );
    await expect(
      safeFetch("https://example.org", AbortSignal.timeout(1000)),
    ).rejects.toThrow("内部ネットワーク");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects oversized bodies while reading the Workers response", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("x".repeat(2_000_001)));
    await expect(
      safeFetch("https://example.org", AbortSignal.timeout(1000)),
    ).rejects.toThrow("2MB");
  });

  it("fetches an arbitrary public page and follows a relative redirect", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "/article" } }),
      )
      .mockResolvedValueOnce(
        new Response("日本語", { headers: { "content-type": "text/html" } }),
      );
    await expect(
      safeFetch("https://example.org", AbortSignal.timeout(1000)),
    ).resolves.toEqual({
      body: "日本語",
      url: "https://example.org/article",
      contentType: "text/html",
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
