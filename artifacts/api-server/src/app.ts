import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import mcpMailRouter from "./routes/mcp-mail";
import { logger } from "./lib/logger";
import { telnyxRouter } from "./telnyx/routes";
import { mountVisitorAnalytics } from "./visitor-analytics";
import { mcpParseError, mountMcp } from "./mcp/admin-mcp";

const app: Express = express();

app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
// Provider signatures cover the ORIGINAL bytes. Mount before JSON/form parsers.
app.use(telnyxRouter);
app.use("/api", telnyxRouter);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api/mcp-mail", mcpMailRouter);
app.use("/api", router);
mountVisitorAnalytics(app);
mountMcp(app);
app.use(mcpParseError);

export default app;
