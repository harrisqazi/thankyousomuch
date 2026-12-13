import { createHash, randomBytes, randomUUID } from "node:crypto";
import express from "express";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

const short = z.string().trim().min(1).max(120);
const id = z.string().uuid();
const contactSchema = z.object({
  email: z.string().trim().email().max(254),
  phone: z.string().trim().max(40).refine(
    value => /^\+?[0-9(). -]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, "")),
    "Enter a valid phone number.",
  ),
});
const listingSchema = z.object({
  street: short,
  city: short,
  state: short,
  acceptingBurials: z.boolean().optional(),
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
  z.object({
    action: z.literal("profile"),
    name: short,
    contact: contactSchema,
    listing: listingSchema.nullable(),
    person: memorialSchema.nullable().optional(),
  }),
  z.object({ action: z.literal("request"), hostId: id, memorial: memorialSchema }),
  z.object({ action: z.literal("review"), requestId: id, accept: z.boolean() }),
  z.object({ action: z.literal("withdraw"), requestId: id }),
]);

type Contact = z.infer<typeof contactSchema>;
type Listing = z.infer<typeof listingSchema> & { contact: string };
type Memorial = z.infer<typeof memorialSchema>;
type Profile = { id: string; key: string; name: string; listing: Listing | null; contact?: Contact; person?: Memorial | null };
type BurialRequest = {
  id: string;
  hostId: string;
  requesterId: string;
  memorial: Memorial;
  requesterContact?: Contact;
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
    id, name, city: listing.city, state: listing.state,
    acceptingBurials: listing.acceptingBurials !== false && !occupied.has(id),
    memorial: occupied.get(id) ?? null,
  }] : []);
  const requests = me ? state.requests.filter(r => r.hostId === me.id || r.requesterId === me.id).map(({ requesterContact, ...r }) => ({
    ...r,
    requesterContact: r.hostId === me.id ? requesterContact : undefined,
    hostName: names.get(r.hostId),
    requesterName: names.get(r.requesterId),
    location: r.status === "accepted" && r.requesterId === me.id
      ? state.profiles.find(profile => profile.id === r.hostId)?.listing
      : undefined,
  })) : [];
  return {
    me: me ? { id: me.id, name: me.name, listing: me.listing, contact: me.contact ?? null, person: me.person ?? null } : null,
    listings,
    requests,
  };
}

function apply(state: State, action: z.infer<typeof actionSchema>, me?: Profile) {
  if (action.action === "profile") {
    const listing = action.listing && {
      ...action.listing,
      acceptingBurials: action.listing.acceptingBurials ?? me?.listing?.acceptingBurials ?? true,
      contact: action.contact.email,
    };
    if (!me) {
      if (state.profiles.length >= 2000) return { error: "GraveLink is at capacity." };
      const token = randomBytes(32).toString("hex");
      const profile: Profile = {
        id: randomUUID(), key: digest(token), name: action.name, listing, contact: action.contact,
        person: action.person ?? null,
      };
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
    me.listing = listing;
    me.contact = action.contact;
    if (action.person !== undefined) me.person = action.person;
    return { me };
  }

  if (!me) return { error: "Create a profile first.", status: 401 };
  if (action.action === "request") {
    if (!me.contact) return { error: "Add an email and phone number to your profile before sending a request." };
    const host = state.profiles.find(profile => profile.id === action.hostId);
    if (!host?.listing || state.requests.some(r => r.hostId === host.id && r.status === "accepted")) {
      return { error: "This property is unavailable." };
    }
    if (host.id !== me.id && host.listing.acceptingBurials === false) {
      return { error: "This property is not accepting new burial requests." };
    }
    if (state.requests.some(r => r.hostId === host.id && r.requesterId === me.id && r.status === "pending")) {
      return { error: "You already have a pending request for this property." };
    }
    if (state.requests.length >= 3000 || state.requests.filter(r => r.requesterId === me.id && r.status === "pending").length >= 10) {
      return { error: "The request limit has been reached." };
    }
    state.requests.push({
      id: randomUUID(), hostId: host.id, requesterId: me.id, memorial: action.memorial,
      requesterContact: me.contact, status: "pending",
    });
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

type Snapshot = { state: State; etag?: string };
type Store = {
  read(): Promise<Snapshot>;
  write(state: State, etag?: string): Promise<boolean>;
};

function blobPath() {
  if (process.env.VERCEL_ENV === "production") return "gravelink/v1/production.json";
  const deployment = process.env.VERCEL_DEPLOYMENT_ID || "development";
  return `gravelink/v1/previews/${deployment}.json`;
}

const blobStore: Store = {
  async read() {
    const blob = await get(blobPath(), {
      access: "private", useCache: false, abortSignal: AbortSignal.timeout(5000),
      // Conditional writes need the ETag for the original, uncompressed representation.
      headers: { "accept-encoding": "identity" },
    });
    if (!blob) return { state: emptyState() };
    if (blob.statusCode !== 200 || !blob.blob.etag) throw new Error("GraveLink snapshot is incomplete");
    return { state: await new Response(blob.stream).json() as State, etag: blob.blob.etag };
  },

  async write(state, etag) {
    try {
      await put(blobPath(), JSON.stringify(state), {
        access: "private",
        addRandomSuffix: false,
        contentType: "application/json",
        ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
        abortSignal: AbortSignal.timeout(5000),
      });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError ||
        (!etag && error instanceof Error && /already exists/i.test(error.message))) return false;
      throw error;
    }
  },
};

function identify(state: State, token?: string) {
  if (!token) return undefined;
  const key = digest(token);
  return state.profiles.find(profile => profile.key === key);
}

export function createGravelink(store: Store = blobStore) {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "12kb" }));

  app.get("/api/gravelink", async (req, res) => {
    try {
      const { state } = await store.read();
      res.json(view(state, identify(state, req.get("x-gravelink-key"))));
    } catch (error) {
      console.error("GraveLink read failed", error instanceof Error ? error.message : "Unknown error");
      res.status(503).json({ error: "GraveLink storage is unavailable. Try again shortly." });
    }
  });

  app.post("/api/gravelink", async (req, res) => {
    const action = actionSchema.safeParse(req.body);
    if (!action.success) {
      res.status(400).json({ error: action.error.issues[0]?.message || "Check the submitted details." });
      return;
    }

    const token = req.get("x-gravelink-key");
    try {
      const deadline = Date.now() + 20_000;
      for (let attempt = 0; attempt < 5 && Date.now() < deadline; attempt++) {
        const { state, etag } = await store.read();
        const me = identify(state, token);
        if (token && !me) {
          res.status(401).json({ error: "This browser’s profile key is no longer valid." });
          return;
        }
        const change = apply(state, action.data, me);
        if ("error" in change) {
          res.status(change.status ?? 409).json({ error: change.error });
          return;
        }
        if (await store.write(state, etag)) {
          res.json({ ...view(state, change.me), token: change.token });
          return;
        }
        await delay(25 * (attempt + 1));
      }
      res.status(409).json({ error: "GraveLink changed while you were saving. Try again." });
    } catch (error) {
      console.error("GraveLink write failed", error instanceof Error ? error.message : "Unknown error");
      res.status(503).json({ error: "GraveLink storage is unavailable. Try again shortly." });
    }
  });

  return app;
}

export default createGravelink();
