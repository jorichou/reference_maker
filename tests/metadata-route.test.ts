import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/metadata/resolve/route";
import { resolveMetadata } from "@/lib/server/metadata";

vi.mock("@/lib/server/metadata", () => ({ resolveMetadata: vi.fn() }));

function request(origin?: string, host = "localhost:3000", extra = {}) {
  return new Request("http://0.0.0.0:3000/api/metadata/resolve", {
    method: "POST",
    headers: {
      host,
      "Content-Type": "application/json",
      ...(origin === undefined ? {} : { origin }),
      ...extra,
    },
    body: JSON.stringify({ input: "https://example.com", kind: "url" }),
  });
}

describe("metadata API origin validation", () => {
  beforeEach(() => {
    vi.stubEnv("APP_ORIGIN", "");
    vi.mocked(resolveMetadata).mockReset();
    vi.mocked(resolveMetadata).mockResolvedValue({
      candidates: [],
      warnings: [],
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    "localhost:3000",
    "127.0.0.1:3000",
    "192.168.1.10:3000",
    "[::1]:3000",
  ])(
    "allows browser requests to %s with an internal request URL",
    async (host) => {
      const response = await POST(request(`http://${host}`, host));
      expect(response.status).toBe(200);
      expect(resolveMetadata).toHaveBeenCalledWith(
        "https://example.com",
        "url",
        expect.any(AbortSignal),
      );
    },
  );

  it.each([
    "https://evil.example",
    "http://localhost:4000",
    "https://localhost:3000",
    "null",
    "",
    "invalid",
    "http://localhost:3000/path",
  ])(
    "rejects invalid or foreign origin %s before fetching metadata",
    async (origin) => {
      expect((await POST(request(origin))).status).toBe(403);
      expect(resolveMetadata).not.toHaveBeenCalled();
    },
  );

  it("allows clients without an Origin header", async () => {
    expect((await POST(request())).status).toBe(200);
  });

  it("uses the configured public origin behind a proxy", async () => {
    vi.stubEnv("APP_ORIGIN", "https://references.example.com");
    expect((await POST(request("https://references.example.com"))).status).toBe(
      200,
    );
    expect((await POST(request("http://localhost:3000"))).status).toBe(403);
  });

  it("does not trust forwarded hosts supplied by the client", async () => {
    expect(
      (
        await POST(
          request("https://evil.example", "localhost:3000", {
            "x-forwarded-host": "evil.example",
            "x-forwarded-proto": "https",
          }),
        )
      ).status,
    ).toBe(403);
    expect(resolveMetadata).not.toHaveBeenCalled();
  });
});
