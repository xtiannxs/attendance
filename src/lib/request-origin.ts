export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;

  try {
    const requestUrl = new URL(request.url);
    const browserUrl = new URL(origin);
    if (browserUrl.origin !== origin) return false;

    // Next.js can reconstruct the URL using its bind address, such as
    // 0.0.0.0. The Host header retains the address the browser requested.
    const host = request.headers.get("host") ?? requestUrl.host;
    return (
      browserUrl.protocol === requestUrl.protocol && browserUrl.host === host
    );
  } catch {
    return false;
  }
}
