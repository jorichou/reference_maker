import { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";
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
