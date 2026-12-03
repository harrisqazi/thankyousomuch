import { timingSafeEqual } from "node:crypto";
import type { ErrorRequestHandler, Express, Request, Response } from "express";
import { get, list } from "@vercel/blob";
import { normalizeDemoState, type DemoState, type LeadDetails } from "../telnyx/state";

const SERVER_NAME = "thankyousomuch";
const SERVER_VERSION = "1.0.0";
const INSTRUCTIONS =
  "Read-only Thank You So Much admin data. Call export_outreach for the outreach list (name, business, phone, email, paid, service). Call list_recent_leads for recent website inquiries and SMS leads, get_lead with an id from that list, and list_bookings for booked SMS appointments plus recent texts. Never invent a lead, phone number, booking, or payment. These tools cannot send messages, change records, or reveal API keys.";

export const OUTREACH_NOTE =
  "paid is yes only when a stored record shows a Stripe payment succeeded. There is no Stripe webhook today, so payment success is not recorded and paid is unknown.";

const SECRET_KEY =
  /(api[-_]?key|secret|password|passwd|token|authorization|credential|private[-_]?key|database[-_]?url|smtp|^BLOB_|^TELNYX_|^RESEND_|^GMAIL_|^TYSM_|^ADMIN_)/i;
const SECRET_VALUE =
  /^(sk_|rk_|whsec_|vercel_blob_|postgres(?:ql)?:\/\/|mongodb(?:\+srv)?:\/\/|Bearer\s+\S+)/i;

export type AdminSnapshot = {
  inquiries: Record<string, unknown>[];
  states: Array<{ businessId: string; state: DemoState }>;
  unavailable: Array<"inquiries" | "sms">;
  inquiriesTruncated?: boolean;
};

export type LoadQuery = { inquiryLimit: number; leadId?: string; allInquiries?: boolean };

type Json = Record<string, unknown>;
type HeaderSource = { get(name: string): string | undefined };
type McpResult = { status: number; headers: Record<string, string>; body: string };

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const TOOLS = [
  {
    name: "list_recent_leads",
    title: "List recent leads",
    description:
      "List the most recent website inquiries and SMS leads. Use this for new form submissions and people who texted the business number.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          description: "How many leads to return. Defaults to 20.",
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "get_lead",
    title: "Get a lead",
    description:
      "Fetch one lead by the id returned from list_recent_leads. Website inquiry ids are the stored inquiry id. SMS ids look like sms:<businessId>:<phone>.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1, maxLength: 200, description: "Lead id from list_recent_leads." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "list_bookings",
    title: "List bookings",
    description:
      "List SMS appointments that have been booked and the most recent inbound and outbound texts. Use this for the booking list and message history. It does not send messages or change bookings.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          description: "How many bookings and recent messages to return. Defaults to 20.",
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "export_outreach",
    title: "Export outreach list",
    description:
      "Export one outreach list of website inquiries and SMS leads. Each row has name, business, contact phone and email, paid (yes only if a stored Stripe payment succeeded, otherwise unknown), service, and other stored details that help outreach. It does not send messages or mark anyone paid.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
];

export function publicJson(value: unknown, depth = 0): unknown {
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => publicJson(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Json = {};
    for (const [key, item] of Object.entries(value)) {
      if (SECRET_KEY.test(key)) continue;
      out[key] = publicJson(item, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") {
    if (SECRET_VALUE.test(value) || /[?&](token|signature|sig)=/i.test(value)) return "[redacted]";
    return value.length > 8000 ? `${value.slice(0, 8000)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  return null;
}

function json(status: number, payload: unknown, extra: Record<string, string> = {}): McpResult {
  return {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extra,
    },
    body: JSON.stringify(payload),
  };
}

function rpcError(id: unknown, code: number, message: string, status = 200): McpResult {
  return json(status, { jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

function unauthorized(): McpResult {
  return json(401, { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } }, {
    "www-authenticate": 'Bearer realm="thankyousomuch"',
  });
}

function bearerMatches(header: string | undefined, expected: string | undefined): boolean {
  if (!expected) return false;
  const match = header ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
  if (!match) return false;
  const got = Buffer.from(match[1]);
  const want = Buffer.from(expected);
  if (got.length !== want.length) return false;
  return timingSafeEqual(got, want);
}

function header(source: HeaderSource, name: string): string | undefined {
  const value = source.get(name);
  return value && value.trim() ? value.trim() : undefined;
}

function prefersSse(accept: string | undefined): boolean {
  if (!accept) return false;
  const types = accept.split(",").map((part) => part.split(";")[0]?.trim().toLowerCase());
  const sse = types.includes("text/event-stream");
  const asJson = types.includes("application/json") || types.includes("*/*");
  return sse && !asJson;
}

function asSse(result: McpResult): McpResult {
  if (result.status !== 200 || !result.body) return result;
  return {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      "x-content-type-options": "nosniff",
    },
    body: `id: 1\nevent: message\ndata: ${result.body}\n\n`,
  };
}

function toolText(payload: unknown, isError = false): Json {
  return {
    content: [{ type: "text", text: JSON.stringify(publicJson(payload), null, 2) }],
    isError,
  };
}

function readLimit(args: Json, id: unknown): number | McpResult {
  if (args.limit === undefined) return 20;
  if (typeof args.limit !== "number" || !Number.isInteger(args.limit) || args.limit < 1 || args.limit > 50) {
    return rpcError(id, -32602, "limit must be an integer from 1 to 50");
  }
  return args.limit;
}

function smsLeadId(businessId: string, phone: string): string {
  return `sms:${businessId}:${phone}`;
}

function latestMessageAt(state: DemoState, phone: string): string {
  let latest = "";
  for (const message of Object.values(state.messages || {})) {
    if (message?.caller === phone && message.at > latest) latest = message.at;
  }
  return latest;
}

function collectSmsLeads(snapshot: AdminSnapshot) {
  const leads = [];
  for (const entry of snapshot.states) {
    for (const lead of Object.values(entry.state.leads || {})) {
      if (!lead?.originatingNumber) continue;
      leads.push({
        id: smsLeadId(entry.businessId, lead.originatingNumber),
        source: "sms" as const,
        businessId: entry.businessId,
        latestMessageAt: latestMessageAt(entry.state, lead.originatingNumber),
        ...lead,
      });
    }
  }
  return leads;
}

function collectMessages(snapshot: AdminSnapshot) {
  const messages = [];
  for (const entry of snapshot.states) {
    for (const [id, message] of Object.entries(entry.state.messages || {})) {
      if (!message) continue;
      messages.push({
        id,
        businessId: entry.businessId,
        direction: message.direction,
        caller: message.caller,
        text: message.text,
        at: message.at,
        status: message.status,
      });
    }
  }
  return messages.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

function inquiryTime(inquiry: Record<string, unknown>): string {
  return typeof inquiry.submittedAt === "string" ? inquiry.submittedAt : "";
}

function leadTime(lead: { latestMessageAt?: string; appointment?: LeadDetails["appointment"]; submittedAt?: string }): string {
  return lead.appointment?.bookedAt || lead.latestMessageAt || lead.submittedAt || "";
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function phoneDigits(value: unknown): string {
  const digits = textOf(value).replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return digits.length >= 10 ? digits.slice(-10) : "";
}

function stripeSucceeded(value: unknown, depth = 0): boolean {
  if (depth > 4 || value == null) return false;
  if (typeof value === "string") return /^(paid|succeeded|success)$/i.test(value.trim());
  if (typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((item) => stripeSucceeded(item, depth + 1));
  return Object.values(value).some((item) => stripeSucceeded(item, depth + 1));
}

/** Yes only for a stored Stripe success. Checkout started, a bare paid flag, or a missing webhook are unknown. */
export function paidFromRecord(record: Record<string, unknown>): "yes" | "unknown" {
  for (const [key, value] of Object.entries(record)) {
    if (!/stripe/i.test(key)) continue;
    if (stripeSucceeded(value)) return "yes";
  }
  return "unknown";
}

export type OutreachList = {
  note: string;
  unavailable: AdminSnapshot["unavailable"];
  truncated: boolean;
  contacts: Array<{
    name: string;
    business: string;
    contact: { phone: string; email: string };
    paid: "yes" | "unknown";
    service: string;
    source: "inquiry" | "sms" | "inquiry+sms";
    id: string;
    submittedAt: string;
    message: string;
    monthlyPrice: string;
    setupPrice: string;
    smsFlow: string;
    appointment: string;
    appointmentAt: string;
    bookedAt: string;
    originatingNumber: string;
    preferredCallback: string;
    businessId: string;
    checkoutStarted: boolean;
    lastInboundText: string;
  }>;
};

function lastInbound(snapshot: AdminSnapshot, phone: string): string {
  const want = phoneDigits(phone);
  if (!want) return "";
  let latest = "";
  let text = "";
  for (const entry of snapshot.states) {
    for (const message of Object.values(entry.state.messages || {})) {
      if (!message || message.direction !== "inbound" || phoneDigits(message.caller) !== want) continue;
      if (message.at >= latest) {
        latest = message.at;
        text = message.text;
      }
    }
  }
  return text;
}

export function exportOutreach(snapshot: AdminSnapshot): OutreachList {
  const smsLeads = collectSmsLeads(snapshot);
  const usedSms = new Set<string>();
  const contacts: OutreachList["contacts"] = [];

  for (const inquiry of snapshot.inquiries) {
    const phone = textOf(inquiry.phone) || textOf(inquiry.preferredCallbackNumber) || textOf(inquiry.originatingNumber);
    const inquiryDigits = phoneDigits(phone);
    const sms = inquiryDigits
      ? smsLeads.find((lead) => !usedSms.has(lead.id)
        && [lead.originatingNumber, lead.preferredCallbackNumber].some((value) => phoneDigits(value) === inquiryDigits))
      : undefined;
    if (sms) usedSms.add(sms.id);
    const message = textOf(inquiry.message);
    contacts.push({
      name: textOf(inquiry.customerName) || sms?.customerName || "",
      business: textOf(inquiry.businessName) || sms?.businessName || "",
      contact: {
        phone: phone || sms?.preferredCallbackNumber || sms?.originatingNumber || "",
        email: textOf(inquiry.email),
      },
      paid: paidFromRecord(inquiry),
      service: textOf(inquiry.productName) || textOf(inquiry.serviceId),
      source: sms ? "inquiry+sms" : "inquiry",
      id: textOf(inquiry.id),
      submittedAt: textOf(inquiry.submittedAt) || sms?.appointment?.bookedAt || sms?.latestMessageAt || "",
      message,
      monthlyPrice: textOf(inquiry.monthlyPrice),
      setupPrice: textOf(inquiry.setupPrice),
      smsFlow: sms?.smsFlow || "",
      appointment: sms?.appointment?.slotLabel || "",
      appointmentAt: sms?.appointment?.at || "",
      bookedAt: sms?.appointment?.bookedAt || "",
      originatingNumber: sms?.originatingNumber || textOf(inquiry.originatingNumber),
      preferredCallback: sms?.preferredCallbackNumber || textOf(inquiry.preferredCallbackNumber),
      businessId: sms?.businessId || "",
      checkoutStarted: /sent to checkout/i.test(message),
      lastInboundText: lastInbound(snapshot, phone || sms?.originatingNumber || ""),
    });
  }

  for (const lead of smsLeads) {
    if (usedSms.has(lead.id)) continue;
    contacts.push({
      name: lead.customerName || "",
      business: lead.businessName || "",
      contact: { phone: lead.preferredCallbackNumber || lead.originatingNumber, email: "" },
      paid: "unknown",
      service: lead.appointment ? "SMS booking" : "SMS lead",
      source: "sms",
      id: lead.id,
      submittedAt: lead.appointment?.bookedAt || lead.latestMessageAt || "",
      message: "",
      monthlyPrice: "",
      setupPrice: "",
      smsFlow: lead.smsFlow || "",
      appointment: lead.appointment?.slotLabel || "",
      appointmentAt: lead.appointment?.at || "",
      bookedAt: lead.appointment?.bookedAt || "",
      originatingNumber: lead.originatingNumber,
      preferredCallback: lead.preferredCallbackNumber || "",
      businessId: lead.businessId,
      checkoutStarted: false,
      lastInboundText: lastInbound(snapshot, lead.originatingNumber),
    });
  }

  contacts.sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : a.submittedAt > b.submittedAt ? -1 : 0));
  return {
    note: OUTREACH_NOTE,
    unavailable: snapshot.unavailable,
    truncated: Boolean(snapshot.inquiriesTruncated),
    contacts: publicJson(contacts) as OutreachList["contacts"],
  };
}

export function callTool(name: string, args: Json, snapshot: AdminSnapshot, id: unknown): McpResult {
  if (name === "list_recent_leads") {
    const limit = readLimit(args, id);
    if (typeof limit !== "number") return limit;
    const merged = [
      ...snapshot.inquiries.map((inquiry) => ({
        sortAt: inquiryTime(inquiry),
        record: { source: "inquiry", ...inquiry },
      })),
      ...collectSmsLeads(snapshot).map((lead) => ({ sortAt: leadTime(lead), record: lead })),
    ].sort((a, b) => (a.sortAt < b.sortAt ? 1 : a.sortAt > b.sortAt ? -1 : 0));
    return json(200, {
      jsonrpc: "2.0",
      id,
      result: toolText({ leads: merged.slice(0, limit).map((item) => item.record), unavailable: snapshot.unavailable }),
    });
  }
  if (name === "get_lead") {
    const leadId = args.id;
    if (typeof leadId !== "string" || leadId.length < 1 || leadId.length > 200) {
      return rpcError(id, -32602, "id must be a string");
    }
    const inquiry = snapshot.inquiries.find((item) => item.id === leadId);
    const sms = collectSmsLeads(snapshot).find((item) => item.id === leadId);
    const lead = inquiry ? { source: "inquiry", ...inquiry } : sms;
    if (!lead) {
      return json(200, {
        jsonrpc: "2.0",
        id,
        result: toolText({ error: "not_found", id: leadId, unavailable: snapshot.unavailable }, true),
      });
    }
    return json(200, { jsonrpc: "2.0", id, result: toolText({ lead: publicJson(lead), unavailable: snapshot.unavailable }) });
  }
  if (name === "export_outreach") {
    return json(200, { jsonrpc: "2.0", id, result: toolText(exportOutreach(snapshot)) });
  }
  if (name === "list_bookings") {
    const limit = readLimit(args, id);
    if (typeof limit !== "number") return limit;
    const bookings = collectSmsLeads(snapshot)
      .filter((lead) => lead.smsFlow === "booked" || lead.appointment)
      .sort((a, b) => (leadTime(a) < leadTime(b) ? 1 : leadTime(a) > leadTime(b) ? -1 : 0));
    return json(200, {
      jsonrpc: "2.0",
      id,
      result: toolText({
        bookings: publicJson(bookings.slice(0, limit)),
        recentMessages: publicJson(collectMessages(snapshot).slice(0, limit)),
        unavailable: snapshot.unavailable,
      }),
    });
  }
  return rpcError(id, -32602, "Unknown tool");
}

function queryFor(method: string, params: Json): LoadQuery {
  const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
    ? params.arguments as Json
    : {};
  const requested = typeof args.limit === "number" && Number.isInteger(args.limit) ? args.limit : 20;
  const limit = Math.min(50, Math.max(1, requested));
  if (method === "get_lead") {
    const leadId = typeof args.id === "string" ? args.id : undefined;
    return { inquiryLimit: leadId?.startsWith("sms:") ? 0 : 1, leadId };
  }
  if (method === "list_bookings") return { inquiryLimit: 0 };
  if (method === "export_outreach") return { inquiryLimit: 1000, allInquiries: true };
  return { inquiryLimit: limit };
}

export async function respondToMcp(input: {
  method: string;
  headers: HeaderSource;
  body: unknown;
  env: { ADMIN_MCP_TOKEN?: string };
  load: (query: LoadQuery) => Promise<AdminSnapshot>;
}): Promise<McpResult> {
  const token = input.env.ADMIN_MCP_TOKEN?.trim();
  if (!bearerMatches(header(input.headers, "authorization"), token)) return unauthorized();

  const protocol = header(input.headers, "mcp-protocol-version");
  if (protocol && !/^\d{4}-\d{2}-\d{2}$/.test(protocol)) {
    return rpcError(null, -32600, "Unsupported protocol version", 400);
  }
  const method = input.method.toUpperCase();
  if (method === "GET") {
    if (protocol && protocol >= "2026-07-28") {
      return json(405, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Method not allowed" } }, {
        allow: "POST",
      });
    }
    return {
      status: 200,
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache, no-transform",
        "x-content-type-options": "nosniff",
      },
      body: "event: endpoint\ndata: https://www.thankyousomuch.ai/mcp\n\nid: 1\ndata: \n\nretry: 15000\n\n",
    };
  }
  if (method === "DELETE") {
    return json(405, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Method not allowed" } }, {
      allow: "POST, GET",
    });
  }
  if (method !== "POST") {
    return json(405, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Method not allowed" } }, {
      allow: "POST, GET",
    });
  }

  if (Array.isArray(input.body) || !input.body || typeof input.body !== "object") {
    return rpcError(null, -32600, "Invalid Request", 400);
  }
  const message = input.body as Json;
  if (message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(message.id, -32600, "Invalid Request", 400);
  }
  const id = message.id;
  const isNotification = !Object.prototype.hasOwnProperty.call(message, "id");
  if (isNotification) {
    return { status: 202, headers: { "cache-control": "no-store" }, body: "" };
  }
  const params = message.params && typeof message.params === "object" && !Array.isArray(message.params)
    ? message.params as Json
    : {};
  const versionHeader: Record<string, string> = protocol ? { "mcp-protocol-version": protocol } : {};

  if (message.method === "initialize") {
    const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-11-25";
    const protocolVersion = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : "2025-11-25";
    return json(200, {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        instructions: INSTRUCTIONS,
      },
    }, { "mcp-protocol-version": protocolVersion });
  }
  if (message.method === "ping") return json(200, { jsonrpc: "2.0", id, result: {} }, versionHeader);
  if (message.method === "tools/list") {
    return json(200, { jsonrpc: "2.0", id, result: { tools: TOOLS } }, versionHeader);
  }
  if (message.method === "resources/list" || message.method === "prompts/list") {
    const key = message.method === "resources/list" ? "resources" : "prompts";
    return json(200, { jsonrpc: "2.0", id, result: { [key]: [] } }, versionHeader);
  }
  if (message.method === "logging/setLevel") return json(200, { jsonrpc: "2.0", id, result: {} }, versionHeader);
  if (message.method === "tools/call") {
    const name = params.name;
    const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
      ? params.arguments as Json
      : {};
    if (typeof name !== "string") return rpcError(id, -32602, "Tool name is required");
    try {
      const snapshot = await input.load(queryFor(name, params));
      const result = callTool(name, args, snapshot, id);
      if (versionHeader["mcp-protocol-version"]) {
        result.headers["mcp-protocol-version"] = versionHeader["mcp-protocol-version"];
      }
      return prefersSse(header(input.headers, "accept")) ? asSse(result) : result;
    } catch {
      return json(200, { jsonrpc: "2.0", id, result: toolText({ error: "storage_unavailable" }, true) }, versionHeader);
    }
  }
  if (message.method.startsWith("notifications/")) {
    return { status: 202, headers: { "cache-control": "no-store" }, body: "" };
  }
  const missing = rpcError(id, -32601, "Method not found");
  return prefersSse(header(input.headers, "accept")) ? asSse(missing) : missing;
}

async function listPrefix(prefix: string, cap: number) {
  const blobs: Array<{ pathname: string; uploadedAt: Date }> = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 100, abortSignal: AbortSignal.timeout(8000) });
    blobs.push(...page.blobs.map((blob) => ({ pathname: blob.pathname, uploadedAt: blob.uploadedAt })));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor && blobs.length < cap);
  return blobs.slice(0, cap);
}

async function readPrivateJson(pathname: string, maxBytes: number): Promise<unknown | null> {
  const result = await get(pathname, {
    access: "private",
    useCache: false,
    abortSignal: AbortSignal.timeout(8000),
  });
  if (!result || result.statusCode !== 200 || result.blob.size > maxBytes) return null;
  try {
    return await new Response(result.stream).json();
  } catch {
    return null;
  }
}

async function loadInquiries(query: LoadQuery, unavailable: AdminSnapshot["unavailable"]) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    unavailable.push("inquiries");
    return [];
  }
  try {
    const cap = query.allInquiries || (query.leadId && !query.leadId.startsWith("sms:"))
      ? 1000
      : Math.max(query.inquiryLimit, 1);
    if (query.leadId?.startsWith("sms:") || (query.inquiryLimit === 0 && !query.leadId && !query.allInquiries)) return [];
    const blobs = await listPrefix("inquiries/", cap);
    blobs.sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : a.uploadedAt > b.uploadedAt ? -1 : 0));
    const chosen = query.leadId
      ? blobs.filter((blob) => blob.pathname.endsWith(`/${query.leadId}.json`)).slice(0, 1)
      : query.allInquiries ? blobs : blobs.slice(0, query.inquiryLimit);
    const inquiries: Record<string, unknown>[] = [];
    for (const blob of chosen) {
      const parsed = await readPrivateJson(blob.pathname, 1_000_000);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) inquiries.push(parsed as Json);
    }
    return inquiries;
  } catch {
    unavailable.push("inquiries");
    return [];
  }
}

async function loadStates(unavailable: AdminSnapshot["unavailable"]) {
  const backend = process.env.TELNYX_STORAGE_BACKEND || "postgres";
  try {
    if (backend === "blob") {
      if (!process.env.BLOB_READ_WRITE_TOKEN) {
        unavailable.push("sms");
        return [];
      }
      const namespace = process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview"
        ? process.env.VERCEL_ENV
        : "development";
      const prefix = `telnyx-demo/v1/${namespace}/`;
      const blobs = await listPrefix(prefix, 50);
      const states = [];
      for (const blob of blobs) {
        if (!blob.pathname.endsWith(".json")) continue;
        const businessId = blob.pathname.slice(prefix.length, -".json".length);
        if (!/^[a-z0-9-]{1,60}$/.test(businessId)) continue;
        const parsed = await readPrivateJson(blob.pathname, 8_000_000);
        states.push({ businessId, state: normalizeDemoState(parsed) });
      }
      return states;
    }
    if (!process.env.DATABASE_URL) {
      unavailable.push("sms");
      return [];
    }
    const { pool } = await import("@workspace/db");
    const result = await pool.query("SELECT business_id, state FROM telnyx_demo_state");
    return result.rows.map((row: { business_id: string; state: unknown }) => ({
      businessId: String(row.business_id),
      state: normalizeDemoState(row.state),
    }));
  } catch {
    unavailable.push("sms");
    return [];
  }
}

export async function loadAdminSnapshot(query: LoadQuery): Promise<AdminSnapshot> {
  const unavailable: AdminSnapshot["unavailable"] = [];
  const [inquiries, states] = await Promise.all([
    loadInquiries(query, unavailable),
    loadStates(unavailable),
  ]);
  return {
    inquiries,
    states,
    unavailable,
    inquiriesTruncated: Boolean(query.allInquiries) && inquiries.length >= 1000,
  };
}

function barePath(path: string): string {
  return path.split("?")[0]?.replace(/\/+$/, "") || "/";
}

export function isMcpPath(path: string): boolean {
  const bare = barePath(path);
  return bare === "/mcp" || bare === "/api/mcp";
}

export function isOutreachPath(path: string): boolean {
  const bare = barePath(path);
  return bare === "/admin/outreach.json" || bare === "/api/admin/outreach" || bare === "/api/admin/outreach.json";
}

export async function respondToOutreach(input: {
  method: string;
  headers: HeaderSource;
  env: { ADMIN_MCP_TOKEN?: string };
  load: (query: LoadQuery) => Promise<AdminSnapshot>;
}): Promise<McpResult> {
  const token = input.env.ADMIN_MCP_TOKEN?.trim();
  if (!bearerMatches(header(input.headers, "authorization"), token)) return unauthorized();
  if (input.method.toUpperCase() !== "GET") {
    return json(405, { error: "Method not allowed" }, { allow: "GET" });
  }
  try {
    const snapshot = await input.load({ inquiryLimit: 1000, allInquiries: true });
    const payload = exportOutreach(snapshot);
    const result = json(200, payload);
    result.body = JSON.stringify(payload, null, 2);
    return result;
  } catch {
    return json(200, { note: OUTREACH_NOTE, unavailable: ["inquiries", "sms"], truncated: false, contacts: [], error: "storage_unavailable" });
  }
}

export function mountMcp(app: Express, deps?: {
  load?: (query: LoadQuery) => Promise<AdminSnapshot>;
  env?: { ADMIN_MCP_TOKEN?: string };
}): void {
  const load = deps?.load ?? loadAdminSnapshot;
  app.use(async (req: Request, res: Response, next) => {
    const outreach = isOutreachPath(req.path);
    if (!outreach && !isMcpPath(req.path)) {
      next();
      return;
    }
    try {
      const headers = { get: (name: string) => req.get(name) || undefined };
      const env = deps?.env ?? process.env;
      const result = outreach
        ? await respondToOutreach({ method: req.method, headers, env, load })
        : await respondToMcp({ method: req.method, headers, body: req.body, env, load });
      res.status(result.status);
      for (const [key, value] of Object.entries(result.headers)) res.setHeader(key, value);
      if (result.body) res.send(result.body);
      else res.end();
    } catch {
      if (!res.headersSent) {
        res.status(500).set("cache-control", "no-store").json({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32603, message: "Internal error" },
        });
      }
    }
  });
}

export const mcpParseError: ErrorRequestHandler = (err, req, res, next) => {
  if (!isMcpPath(req.path)) {
    next(err);
    return;
  }
  res.status(400).set("cache-control", "no-store").json({
    jsonrpc: "2.0",
    id: null,
    error: { code: -32700, message: "Parse error" },
  });
};
