import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";

const router = Router();
const short = z.string().trim().min(1).max(120);
const id = z.string().uuid();
const listingSchema = z.object({
  street: short,
  city: short,
  state: short,
  contact: z.string().trim().email().max(254),
});
const memorialSchema = z.object({
  name: short,
  birthdate: z.union([z.string().date(), z.literal("")]),
  deathdate: z.union([z.string().date(), z.literal("")]),
  birthplace: z.string().trim().max(120),
  notes: z.string().trim().max(500),
}).refine(({ birthdate, deathdate }) => !birthdate || !deathdate || birthdate <= deathdate, {
  message: "The date of death must be on or after the date of birth.",
});
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("profile"), name: short, listing: listingSchema.nullable() }),
  z.object({ action: z.literal("request"), hostId: id, memorial: memorialSchema }),
  z.object({ action: z.literal("review"), requestId: id, accept: z.boolean() }),
  z.object({ action: z.literal("withdraw"), requestId: id }),
]);

type Listing = z.infer<typeof listingSchema>;
type Memorial = z.infer<typeof memorialSchema>;
type Profile = { id: string; key: string; name: string; listing: Listing | null };
type BurialRequest = {
  id: string;
  hostId: string;
  requesterId: string;
  memorial: Memorial;
  status: "pending" | "accepted" | "declined";
};
type State = { profiles: Profile[]; requests: BurialRequest[] };

function emptyState(): State {
  return { profiles: [], requests: [] };
}

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function view(state: State, me?: Profile) {
  const occupied = new Map(state.requests.filter(r => r.status === "accepted").map(r => [r.hostId, r.memorial]));
  const names = new Map(state.profiles.map(profile => [profile.id, profile.name]));
  const listings = state.profiles.flatMap(({ id, name, listing }) => listing ? [{
    id, name, city: listing.city, state: listing.state, memorial: occupied.get(id) ?? null,
  }] : []);
  const requests = me ? state.requests.filter(r => r.hostId === me.id || r.requesterId === me.id).map(r => ({
    ...r,
    hostName: names.get(r.hostId),
    requesterName: names.get(r.requesterId),
    location: r.status === "accepted" && r.requesterId === me.id
      ? state.profiles.find(profile => profile.id === r.hostId)?.listing
      : undefined,
  })) : [];
  return { me: me ? { id: me.id, name: me.name, listing: me.listing } : null, listings, requests };
}

function apply(state: State, action: z.infer<typeof actionSchema>, me?: Profile) {
  if (action.action === "profile") {
    if (!me) {
      if (state.profiles.length >= 2000) return { error: "GraveLink is at capacity." };
      const token = randomBytes(32).toString("hex");
      const profile = { id: randomUUID(), key: digest(token), name: action.name, listing: action.listing };
      state.profiles.push(profile);
      return { me: profile, token };
    }

    const addressChanged = !action.listing || !me.listing ||
      action.listing.street !== me.listing.street || action.listing.city !== me.listing.city ||
      action.listing.state !== me.listing.state;
    const hasBurial = state.requests.some(r => r.hostId === me.id && r.status === "accepted");
    if (hasBurial && addressChanged) {
      return { error: "The address of a property with an approved memorial is locked." };
    }
    if (addressChanged) {
      for (const request of state.requests) {
        if (request.hostId === me.id && request.status === "pending") request.status = "declined";
      }
    }
    me.name = action.name;
    me.listing = action.listing;
    return { me };
  }

  if (!me) return { error: "Create a profile first.", status: 401 };
  if (action.action === "request") {
    const host = state.profiles.find(profile => profile.id === action.hostId);
    if (!host?.listing || me.id === host.id || state.requests.some(r => r.hostId === host.id && r.status === "accepted")) {
      return { error: "This property is unavailable." };
    }
    if (state.requests.some(r => r.hostId === host.id && r.requesterId === me.id && r.status === "pending")) {
      return { error: "You already have a pending request for this property." };
    }
    if (state.requests.length >= 3000 || state.requests.filter(r => r.requesterId === me.id && r.status === "pending").length >= 10) {
      return { error: "The request limit has been reached." };
    }
    state.requests.push({ id: randomUUID(), hostId: host.id, requesterId: me.id, memorial: action.memorial, status: "pending" });
    return { me };
  }

  const request = state.requests.find(r => r.id === action.requestId);
  const owner = action.action === "withdraw" ? request?.requesterId : request?.hostId;
  if (!request || owner !== me.id) return { error: "Request not found.", status: 404 };
  if (request.status !== "pending") return { error: "This request has already been resolved." };
  if (action.action === "withdraw") {
    state.requests = state.requests.filter(r => r.id !== request.id);
  } else if (action.accept) {
    if (!me.listing) return { error: "This property is unavailable." };
    for (const candidate of state.requests) {
      if (candidate.hostId === me.id && candidate.status === "pending") candidate.status = "declined";
    }
    request.status = "accepted";
  } else {
    request.status = "declined";
  }
  return { me };
}

router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", async (req, res) => {
  try {
    const { pool } = await import("@workspace/db");
    const exists = await pool.query("SELECT to_regclass('gravelink_state') AS table_name");
    const state: State = exists.rows[0].table_name
      ? (await pool.query("SELECT state FROM gravelink_state WHERE id = 1")).rows[0]?.state ?? emptyState()
      : emptyState();
    const token = req.get("x-gravelink-key");
    const me = token && state.profiles.find(profile => profile.key === digest(token));
    res.json(view(state, me || undefined));
  } catch (error) {
    req.log?.error({ err: error }, "GraveLink read failed");
    res.status(503).json({ error: "GraveLink storage is unavailable. Try again shortly." });
  }
});

router.post("/", async (req, res) => {
  const action = actionSchema.safeParse(req.body);
  if (!action.success) {
    res.status(400).json({ error: action.error.issues[0]?.message || "Check the submitted details." });
    return;
  }

  try {
    const { pool } = await import("@workspace/db");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize initialization and updates across Vercel instances.
      await client.query("SELECT pg_advisory_xact_lock(1840636371)");
      await client.query(`CREATE TABLE IF NOT EXISTS gravelink_state (
        id integer PRIMARY KEY CHECK (id = 1),
        state jsonb NOT NULL
      )`);
      const result = await client.query("SELECT state FROM gravelink_state WHERE id = 1");
      const state: State = result.rows[0]?.state ?? emptyState();
      const token = req.get("x-gravelink-key");
      const me = token ? state.profiles.find(profile => profile.key === digest(token)) : undefined;
      const change = token && !me ? { error: "This browser’s profile key is no longer valid.", status: 401 } : apply(state, action.data, me);

      if ("error" in change) {
        await client.query("ROLLBACK");
        res.status(change.status ?? 409).json({ error: change.error });
        return;
      }
      await client.query(
        "INSERT INTO gravelink_state (id, state) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state",
        [JSON.stringify(state)],
      );
      await client.query("COMMIT");
      res.json({ ...view(state, change.me), token: change.token });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    req.log?.error({ err: error }, "GraveLink write failed");
    res.status(503).json({ error: "GraveLink storage is unavailable. Try again shortly." });
  }
});

export default router;
