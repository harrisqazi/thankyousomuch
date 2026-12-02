// Explicit Vercel entrypoint so /mcp is rewritten onto the existing Express app.
import app from "../artifacts/api-server/dist/app.mjs";

export const config = { api: { bodyParser: false } };

export default app;
