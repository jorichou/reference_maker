import { z } from "zod";
import { resolveMetadata } from "@/lib/server/metadata";
export const runtime = "nodejs";
const inputSchema = z.object({
  input: z.string().min(1).max(2000),
  kind: z.enum(["auto", "url", "doi", "isbn", "title"]).default("auto"),
});
let active = 0;
let requests = 0;
let windowStart = Date.now();
export async function POST(request: Request) {
  if (
    request.headers.get("origin") &&
    request.headers.get("origin") !== new URL(request.url).origin
  )
    return Response.json(
      { error: "別のサイトからのリクエストは受け付けません。" },
      { status: 403 },
    );
  if (Date.now() - windowStart > 60000) {
    requests = 0;
    windowStart = Date.now();
  }
  if (active >= 8 || requests >= 60)
    return Response.json(
      { error: "取得が混み合っています。少し待って再試行してください。" },
      { status: 429 },
    );
  active++;
  requests++;
  try {
    const reader = request.body?.getReader();
    let body = "",
      size = 0;
    if (!reader) throw Error("入力がありません");
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 16000) {
        await reader.cancel();
        return Response.json(
          { error: "入力が大きすぎます。" },
          { status: 413 },
        );
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    const data = inputSchema.parse(JSON.parse(body));
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(15000),
    ]);
    return Response.json(await resolveMetadata(data.input, data.kind, signal), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const userSafe =
      /入力|形式|ISBN|DOI|内部ネットワーク|取得できません|HTML以外|多すぎ|2MB/.test(
        message,
      );
    return Response.json(
      {
        error: userSafe
          ? message
          : "情報を取得できませんでした。入力を確認して再試行するか、手動で登録してください。",
        code: "METADATA_UNAVAILABLE",
      },
      { status: 400 },
    );
  } finally {
    active--;
  }
}
