// Route nested dashboard requests to the same authenticated Express handler.
import app from "../../artifacts/api-server/dist/app.mjs";
export const config = { api: { bodyParser: false } };
export default app;
