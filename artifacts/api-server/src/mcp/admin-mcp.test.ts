import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import app from "../app";
import {
  callTool,
  exportOutreach,
  publicJson,
  respondToMcp,
  respondToOutreach,
  type AdminSnapshot,
} from "./admin-mcp";
import { emptyState, type LeadDetails } from "../telnyx/state";

const env = { ADMIN_MCP_TOKEN: "test-token-value" };
const headers = {
  get(name: string) {
    const value = name.toLowerCase() === "authorization" ? "Bearer test-token-value" : undefined;
    return name.toLowerCase() === "accept" ? "application/json, text/event-stream" : value;
  },
};

function snapshot(): AdminSnapshot {
  const state = emptyState();
  const lead = {
    originatingNumber: "+12025550123",
    customerName: "Jordan Example",
    businessName: "Example Plumbing",
    preferredCallbackNumber: "+12025550199",
    smsFlow: "booked",
    appointment: {
      slotLabel: "Monday 10:00 AM ET",
      at: "2026-11-02T15:00:00.000Z",
      bookedAt: "2026-11-01T16:00:00.000Z",
    },
  } as LeadDetails & { token?: string };
  lead.token = "should-not-leak";
  state.leads = { abc: lead };
  state.messages = {
    m1: {
      direction: "inbound",
      caller: "+12025550123",
      text: "Hi from the customer",
      at: "2026-11-01T15:30:00.000Z",
      status: "received",
    },
  };
  return {
    unavailable: [],
    states: [{ businessId: "tysm-demo", state }],
    inquiries: [{
      id: "inq-1",
      submittedAt: "2026-11-01T15:00:00.000Z",
      customerName: "Ada",
      businessName: "Ada Co",
      email: "ada@example.com",
      phone: "+12025550100",
      message: "Need a receptionist",
      apiKey: "sk_live_should_not_leak",
    }],
  };
}

const load = async () => snapshot();

test("publicJson drops secret keys and secret-shaped values", () => {
  const cleaned = publicJson({ phone: "+12025550100", apiKey: "sk_live_abc", nested: { password: "x", note: "ok" } }) as {
    phone: string;
    apiKey?: string;
    nested: { password?: string; note: string };
  };
  assert.equal(cleaned.phone, "+12025550100");
  assert.equal(cleaned.apiKey, undefined);
  assert.equal(cleaned.nested.password, undefined);
  assert.equal(cleaned.nested.note, "ok");
  assert.equal(publicJson("sk_live_abc"), "[redacted]");
});

test("unset or wrong token is 401 and does not load data", async () => {
  let loaded = false;
  const guarded = async () => {
    loaded = true;
    return snapshot();
  };
  const init = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "0" } },
  };
  const missing = await respondToMcp({
    method: "POST",
    headers,
    body: init,
    env: {},
    load: guarded,
  });
  assert.equal(missing.status, 401);
  assert.equal(loaded, false);
  assert.equal(missing.body.includes("list_recent_leads"), false);
  assert.equal(missing.body.includes("Ada"), false);
  const wrong = await respondToMcp({
    method: "POST",
    headers: { get: () => "Bearer not-the-token" },
    body: init,
    env,
    load: guarded,
  });
  assert.equal(wrong.status, 401);
  assert.equal(loaded, false);
});

test("initialize, tools/list, and notifications", async () => {
  const init = await respondToMcp({
    method: "POST",
    headers,
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "0" } },
    },
    env,
    load,
  });
  assert.equal(init.status, 200);
  const body = JSON.parse(init.body) as { result: { protocolVersion: string; serverInfo: { name: string } } };
  assert.equal(body.result.protocolVersion, "2025-11-25");
  assert.equal(body.result.serverInfo.name, "thankyousomuch");
  const tools = await respondToMcp({
    method: "POST",
    headers,
    body: { jsonrpc: "2.0", id: 2, method: "tools/list" },
    env,
    load,
  });
  const names = (JSON.parse(tools.body) as { result: { tools: Array<{ name: string; annotations: { readOnlyHint: boolean } }> } }).result.tools;
  assert.deepEqual(names.map((tool) => tool.name), ["list_recent_leads", "get_lead", "list_bookings", "export_outreach"]);
  assert.equal(names.every((tool) => tool.annotations.readOnlyHint), true);
  const note = await respondToMcp({
    method: "POST",
    headers,
    body: { jsonrpc: "2.0", method: "notifications/initialized" },
    env,
    load,
  });
  assert.equal(note.status, 202);
  assert.equal(note.body, "");
});

test("tools return admin fields and strip secrets", async () => {
  const listed = await respondToMcp({
    method: "POST",
    headers,
    body: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_recent_leads", arguments: { limit: 10 } } },
    env,
    load,
  });
  assert.equal(listed.status, 200);
  const text = (JSON.parse(listed.body) as { result: { content: Array<{ text: string }> } }).result.content[0].text;
  assert.equal(text.includes("+12025550100"), true);
  assert.equal(text.includes("ada@example.com"), true);
  assert.equal(text.includes("sk_live_should_not_leak"), false);
  assert.equal(text.includes("should-not-leak"), false);
  const one = callTool("get_lead", { id: "inq-1" }, snapshot(), 4);
  const leadText = (JSON.parse(one.body) as { result: { content: Array<{ text: string }> } }).result.content[0].text;
  assert.equal(JSON.parse(leadText).lead.customerName, "Ada");
  const missing = callTool("get_lead", { id: "missing" }, snapshot(), 5);
  assert.equal((JSON.parse(missing.body) as { result: { isError: boolean } }).result.isError, true);
  const bookings = callTool("list_bookings", { limit: 5 }, snapshot(), 6);
  const bookingText = (JSON.parse(bookings.body) as { result: { content: Array<{ text: string }> } }).result.content[0].text;
  const parsed = JSON.parse(bookingText) as { bookings: Array<{ customerName: string }>; recentMessages: Array<{ text: string }> };
  assert.equal(parsed.bookings[0].customerName, "Jordan Example");
  assert.equal(parsed.recentMessages[0].text, "Hi from the customer");
  assert.equal(bookingText.includes("should-not-leak"), false);
});

test("export_outreach lists stored contacts and does not invent paid=yes", () => {
  const data = snapshot();
  data.inquiries[0].message = "[Ready to move forward — sent to checkout]\nNeed a receptionist";
  data.inquiries[0].productName = "24/7 AI Receptionist";
  data.inquiries[0].paid = true;
  data.inquiries[0].apiKey = "sk_live_should_not_leak";
  data.inquiries.push({
    id: "inq-paid",
    submittedAt: "2026-11-03T15:00:00.000Z",
    customerName: "Bea",
    businessName: "Bea Co",
    email: "bea@example.com",
    phone: "+12025550123",
    productName: "Missed Call Rescue",
    serviceId: "missed-call-rescue",
    message: "already a customer",
    stripePaymentStatus: "succeeded",
  });
  const list = exportOutreach(data);
  assert.match(list.note, /no Stripe webhook/i);
  const ada = list.contacts.find((contact) => contact.name === "Ada");
  const bea = list.contacts.find((contact) => contact.name === "Bea");
  assert.ok(ada);
  assert.equal(ada.paid, "unknown");
  assert.equal(ada.checkoutStarted, true);
  assert.equal(ada.service, "24/7 AI Receptionist");
  assert.equal(ada.contact.email, "ada@example.com");
  assert.equal(ada.contact.phone, "+12025550100");
  assert.equal(ada.source, "inquiry");
  assert.ok(bea);
  assert.equal(bea.paid, "yes");
  assert.equal(bea.source, "inquiry+sms");
  assert.equal(bea.contact.phone, "+12025550123");
  assert.equal(bea.appointment.includes("Monday"), true);
  assert.equal(bea.lastInboundText, "Hi from the customer");
  assert.equal(JSON.stringify(list).includes("sk_live_should_not_leak"), false);
  assert.equal(JSON.stringify(list).includes("should-not-leak"), false);
  assert.equal(list.contacts.some((contact) => contact.source === "sms" && contact.contact.phone === "+12025550123"), false);
  const viaTool = callTool("export_outreach", {}, data, 9);
  const text = (JSON.parse(viaTool.body) as { result: { content: Array<{ text: string }> } }).result.content[0].text;
  assert.equal(JSON.parse(text).contacts.length, list.contacts.length);
});

test("outreach JSON requires the bearer token", async () => {
  let loaded = false;
  const denied = await respondToOutreach({
    method: "GET",
    headers,
    env: {},
    load: async () => {
      loaded = true;
      return snapshot();
    },
  });
  assert.equal(denied.status, 401);
  assert.equal(loaded, false);
  assert.equal(denied.body.includes("Ada"), false);
  const allowed = await respondToOutreach({
    method: "GET",
    headers,
    env,
    load: async () => snapshot(),
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers["content-type"], "application/json");
  const body = JSON.parse(allowed.body) as { contacts: Array<{ name: string; paid: string }> };
  assert.equal(body.contacts[0].paid, "unknown");
  assert.equal(body.contacts.some((contact) => contact.name === "Jordan Example"), true);
});

test("GET answers the SSE handshake and a newer protocol gets 405", async () => {
  const sse = await respondToMcp({ method: "GET", headers, body: undefined, env, load });
  assert.equal(sse.status, 200);
  assert.equal(sse.headers["content-type"], "text/event-stream");
  assert.equal(sse.body.startsWith("event: endpoint\ndata: https://www.thankyousomuch.ai/mcp\n"), true);
  assert.equal(sse.body.includes("test-token-value"), false);
  const modern = await respondToMcp({
    method: "GET",
    headers: {
      get(name: string) {
        if (name.toLowerCase() === "authorization") return "Bearer test-token-value";
        if (name.toLowerCase() === "mcp-protocol-version") return "2026-07-28";
        return undefined;
      },
    },
    body: undefined,
    env,
    load,
  });
  assert.equal(modern.status, 405);
  const open = await respondToMcp({ method: "GET", headers, body: undefined, env: {}, load });
  assert.equal(open.status, 401);
});

test("express /mcp and /api/mcp enforce the bearer token", async () => {
  delete process.env.ADMIN_MCP_TOKEN;
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  const init = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "0" } },
  });
  try {
    const denied = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: init,
    });
    assert.equal(denied.status, 401);
    assert.equal((await denied.text()).includes("list_recent_leads"), false);
    process.env.ADMIN_MCP_TOKEN = "test-token-value";
    const allowed = await fetch(`http://127.0.0.1:${port}/api/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer test-token-value",
      },
      body: init,
    });
    assert.equal(allowed.status, 200);
    const parsed = await allowed.json() as { result: { serverInfo: { name: string } } };
    assert.equal(parsed.result.serverInfo.name, "thankyousomuch");
    const outreach = await fetch(`http://127.0.0.1:${port}/admin/outreach.json`, {
      headers: { authorization: "Bearer test-token-value" },
    });
    assert.equal(outreach.status, 200);
    const outreachBody = await outreach.json() as { note: string; contacts: unknown[] };
    assert.match(outreachBody.note, /no Stripe webhook/i);
    assert.ok(Array.isArray(outreachBody.contacts));
    const rewritten = await fetch(`http://127.0.0.1:${port}/api/admin/outreach`);
    assert.equal(rewritten.status, 401);
  } finally {
    delete process.env.ADMIN_MCP_TOKEN;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
