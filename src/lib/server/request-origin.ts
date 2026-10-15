/** Next.js may construct request.url using the internal listening address. */
export function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true;

  try {
    const parsed = new URL(origin);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.origin !== origin
    )
      return false;

    // Set explicitly when a reverse proxy changes the host or protocol.
    const configured = process.env.APP_ORIGIN;
    if (configured) return origin === new URL(configured).origin;

    const target = new URL(request.url);
    const host = request.headers.get("host");
    // Forwarded headers are not trusted as an allowlist.
    return origin === `${target.protocol}//${host ?? target.host}`;
  } catch {
    return false;
  }
}
