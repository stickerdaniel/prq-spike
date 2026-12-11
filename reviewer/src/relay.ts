const FORWARDED = ["authorization", "x-api-key", "content-type", "accept", "anthropic-version", "anthropic-beta"]

export const serveRelay = (socket: string, port: number) =>
  Bun.serve({
    hostname: "127.0.0.1",
    port,
    idleTimeout: 0,
    fetch: (request) => {
      const url = new URL(request.url)
      const headers = new Headers()
      for (const name of FORWARDED) {
        const value = request.headers.get(name)
        if (value !== null) headers.set(name, value)
      }
      return fetch(`http://broker${url.pathname}${url.search}`, {
        unix: socket,
        method: request.method,
        headers,
        body: request.body,
        signal: request.signal,
        redirect: "manual",
      }).catch(() => Response.json({ error: { message: "broker unavailable" } }, { status: 502 }))
    },
  })
