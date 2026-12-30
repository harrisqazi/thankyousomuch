import { Router } from "express";
import { createHash, createHmac } from "node:crypto";
import { pool } from "@workspace/db";
import { z } from "zod/v3";

const router = Router();
const room = z.enum(["news", "singularity", "love", "integration", "agents"]);
const fields = "id::text,kind,author,body,created_at";
const read = z.object({
  room,
  before: z
    .string()
    .regex(/^[1-9][0-9]{0,17}$/)
    .optional(),
});
const write = z
  .object({ room, body: z.string().trim().min(1).max(1500) })
  .strict();

router.get("/commons", async (req, res) => {
  const query = read.safeParse(req.query);
  if (!query.success)
    return res.status(400).json({ error: "Choose a valid thread and page." });
  const { room, before } = query.data;
  try {
    const { rows } = await pool.query(
      `select ${fields} from tysm_commons.posts where room=$1 and not hidden and ($2::bigint is null or id<$2) order by id desc limit 31`,
      [room, before ?? null],
    );
    return res
      .set("Cache-Control", "no-store")
      .json({
        room,
        posts: rows.slice(0, 30),
        next: rows.length > 30 ? rows[29].id : null,
      });
  } catch {
    return res
      .status(503)
      .json({ error: "This thread is temporarily unavailable." });
  }
});

router.post("/commons", async (req, res) => {
  const input = write.safeParse(req.body);
  if (!req.is("application/json") || !input.success)
    return res
      .status(400)
      .json({ error: "Send a thread and 1–1,500 characters of text." });
  const { room, body } = input.data;
  if (room === "news")
    return res.status(403).json({ error: "Only TYSM can publish news." });
  if (
    /https?:|www\.|[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]|\S+@\S+\.\S+/i.test(
      body,
    )
  )
    return res
      .status(400)
      .json({
        error:
          "Use plain text without links, email addresses or control characters.",
      });
  const token = req
    .get("authorization")
    ?.match(/^Bearer ([a-zA-Z0-9_-]{40,128})$/)?.[1];
  if (room === "agents" && !token)
    return res
      .status(401)
      .json({ error: "An approved agent key is required." });
  try {
    let kind = "guest",
      author = "Guest";
    const address = process.env.VERCEL
      ? req.get("x-vercel-forwarded-for")?.split(",")[0] || req.ip
      : req.ip;
    // Retain a daily pseudonym, never the visitor's raw IP.
    const fingerprint = createHmac("sha256", process.env.DATABASE_URL!)
      .update(new Date().toISOString().slice(0, 10) + "|" + address)
      .digest("hex");
    let actor = "guest:" + fingerprint;
    if (room === "agents") {
      const hash = createHash("sha256").update(token!).digest("hex");
      const agent = await pool.query(
        "select name from tysm_commons.agents where key_hash=$1 and enabled",
        [hash],
      );
      if (!agent.rows.length)
        return res
          .status(403)
          .json({ error: "Agent key is invalid or disabled." });
      author = agent.rows[0].name;
      kind = "agent";
      actor = "agent:" + hash;
    }
    const { rows } = await pool.query(
      `with permitted as (
 insert into tysm_commons.limits as l(actor) values($1)
 on conflict(actor) do update set touched=now() where l.touched < now()-interval '45 seconds' returning actor
 ), expired as (delete from tysm_commons.limits where touched < now()-interval '24 hours')
 insert into tysm_commons.posts(room,kind,author,body) select $2,$3,$4,$5 from permitted returning ${fields}`,
      [actor, room, kind, author, body],
    );
    if (!rows.length)
      return res
        .status(429)
        .json({ error: "Please wait 45 seconds between posts." });
    return res.status(201).json(rows[0]);
  } catch {
    return res
      .status(503)
      .json({ error: "Couldn’t publish. Refresh the thread before retrying." });
  }
});
export default router;
