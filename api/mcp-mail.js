import app from "../artifacts/api-server/dist/app.mjs";

export const config = { api: { bodyParser: false } };

export default function handler(req, res) {
  const parsed = new URL(req.url || "/", "http://localhost");
  const route = parsed.searchParams.get("route");
  if (!route || !route.startsWith("/") || route.startsWith("//")) {
    return res.status(400).json({ error: "invalid_route" });
  }
  parsed.searchParams.delete("route");
  req.url = `/api/mcp-mail${route}${parsed.search}`;
  return app(req, res);
}