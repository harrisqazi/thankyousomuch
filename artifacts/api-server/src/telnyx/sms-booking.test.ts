import { test } from "node:test";
import assert from "node:assert/strict";
import { businesses } from "./config";
import { emptyState, key, type DemoState, type StateStore } from "./state";
import { recordMessage, type MessagingEvent } from "./service";
import { inboundGreetingText, isGreeting, isGreetingOnly, looksLikePersonName } from "./sms-booking";

const phrases = [
  "how can we help?",
  "How can we help?",
  "HOW CAN WE HELP",
  "how can we help",
  "how can we help!",
  "how can we help.",
  "how can we help,",
  "how can we help?!",
  "  How   can we help?  ",
  "\uFEFFHow can we help?\n",
];

test("how can we help matches HI, HELLO, and HEY with any case and optional punctuation", () => {
  for (const text of ["hi", "HI", "hello", "HELLO", "hey", "hey!"]) {
    assert.equal(isGreeting(text), true, text);
    assert.equal(isGreetingOnly(text), true, text);
  }
  for (const text of phrases) {
    assert.equal(isGreeting(text), true, text);
    assert.equal(isGreetingOnly(text), true, text);
    assert.equal(looksLikePersonName(text), false, text);
  }
  assert.equal(isGreeting("how can we help? I need a call"), true);
  assert.equal(isGreetingOnly("how can we help? I need a call"), false);
  for (const text of ["how can we", "help", "help?", "howdy", "high", "hello there friend"]) {
    assert.equal(isGreetingOnly(text), false, text);
  }
  assert.equal(isGreeting("help"), false);
  assert.equal(isGreeting("how can we"), false);
});

const businessPhrases = [
  "help me with my business",
  "Help me with my business",
  "HELP ME WITH MY BUSINESS",
  "help me with my business!",
  "help me with my business.",
  "help me with my business?",
  "help me with my business?!",
  "  Help   me with my business.  ",
  "\uFEFFhelp me with my business\n",
];

test("help me with my business matches HI with any case and optional punctuation", () => {
  for (const text of businessPhrases) {
    assert.equal(isGreeting(text), true, text);
    assert.equal(isGreetingOnly(text), true, text);
    assert.equal(looksLikePersonName(text), false, text);
  }
  assert.equal(isGreeting("help me with my business please"), true);
  assert.equal(isGreetingOnly("help me with my business please"), false);
  for (const text of ["help", "help?", "help me", "help me with my", "help me with my businesses"]) {
    assert.equal(isGreeting(text), false, text);
    assert.equal(isGreetingOnly(text), false, text);
  }
});

test("help me with my business starts the same opener as HI", async () => {
  const business = { ...businesses({} as NodeJS.ProcessEnv)[0], outboundSmsApproved: true };
  const store = memoryStore();
  const result = await recordMessage(store, business, received("Help me with my business.", business, "business-phrase"));
  assert.equal(result.greetingMatched, true);
  assert.equal(result.jobQueued, true);
  const state = store.states[business.id];
  const sms = Object.values(state.jobs).filter(job => job.kind === "sms");
  assert.equal(sms.length, 1);
  assert.equal(sms[0].text, inboundGreetingText);
  assert.equal(state.leads?.[key("+12025550123")]?.smsFlow, "awaiting_details");
});

test("how can we help starts the same opener as HI", async () => {
  const business = { ...businesses({} as NodeJS.ProcessEnv)[0], outboundSmsApproved: true };
  const store = memoryStore();
  const result = await recordMessage(store, business, received("How can we help?", business));
  assert.equal(result.greetingMatched, true);
  assert.equal(result.jobQueued, true);
  const state = store.states[business.id];
  const sms = Object.values(state.jobs).filter(job => job.kind === "sms");
  assert.equal(sms.length, 1);
  assert.equal(sms[0].text, inboundGreetingText);
  assert.equal(state.leads?.[key("+12025550123")]?.smsFlow, "awaiting_details");
});

function memoryStore(): StateStore & { states: Record<string, DemoState> } {
  const states: Record<string, DemoState> = {};
  let queue = Promise.resolve();
  return {
    states,
    health: async () => true,
    transaction<T>(id: string, change: (state: DemoState) => T): Promise<T> {
      const work = queue.then(() => {
        const state = structuredClone(states[id] || emptyState());
        const value = change(state);
        states[id] = state;
        return value;
      });
      queue = work.then(() => undefined, () => undefined);
      return work;
    },
  };
}

function received(text: string, business: { number: string; profileId: string }, id = "help-phrase"): MessagingEvent {
  return { data: {
    id: `event-${id}`, event_type: "message.received", occurred_at: "2026-10-29T12:00:00.000Z",
    payload: {
      id, messaging_profile_id: business.profileId, direction: "inbound",
      from: { phone_number: "+12025550123" }, to: [{ phone_number: business.number }], text,
    },
  } };
}
