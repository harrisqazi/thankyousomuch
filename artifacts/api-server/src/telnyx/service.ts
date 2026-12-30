import type { Business } from "./config";
import { enqueue, key, type StateStore } from "./state";
import { getVoiceFlow, spokenPrompt, fillText, introductoryText, consentVersion, consentDisclosure } from "../phone-system/flows";
import type { VoiceFlow } from "../phone-system/text-to-speech";
import { openingPrompt, sayAndHangupXml, sayXml, texmlBaseUrl } from "./texml";
import { leadSummary, updateLead } from "./lead-details";
import {
  appointmentEmail, bookingConfirmedText, inboundGreetingText, inboundText, isGreeting, isGreetingOnly,
  matchSlot, offerSlots, parseNameAndNumber, slotPrompt, unrecognizedReplyText,
} from "./sms-booking";

export const DISCLOSURE_VERSION = consentVersion;
export const disclosure = (business: Business) =>
  spokenPrompt(business, getVoiceFlow(business.flowId));

export class DemoError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export type VoiceInput = { From: string; To: string; CallSid: string; Digits?: string };
export function voiceInput(value: Record<string, unknown>): VoiceInput {
  if (typeof value.From !== "string" || !/^\+[1-9]\d{7,14}$/.test(value.From)
    || typeof value.To !== "string" || !/^\+[1-9]\d{7,14}$/.test(value.To)
    || typeof value.CallSid !== "string" || !value.CallSid || value.CallSid.length > 256
    || (value.Digits !== undefined && (typeof value.Digits !== "string" || value.Digits.length > 10))) {
    throw new DemoError(400, "Invalid voice payload");
  }
  return value as VoiceInput;
}
export const xmlEscape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
export const sayAndHangup = (text: string, _flow?: VoiceFlow) => sayAndHangupXml(text);

export async function incomingCall(store: StateStore, business: Business, input: VoiceInput, now = new Date()) {
  const call = await store.transaction(business.id, state => {
    const id = key(input.CallSid);
    const existing = state.calls[id];
    if (existing && (existing.caller !== input.From || existing.called !== input.To)) {
      throw new DemoError(409, "Call identity mismatch");
    }
    if (!existing) {
      const flow = getVoiceFlow(business.flowId);
      state.calls[id] = {
        caller: input.From, called: input.To, callId: input.CallSid,
        at: now.toISOString(), disclosure: spokenPrompt(business, flow),
        consentPreamble: consentDisclosure(business, flow),
        greeting: fillText(flow.greeting, business, flow),
        flowId: business.flowId, flow,
        disclosureVersion: `${DISCLOSURE_VERSION}:${business.flowId}:${flow.version}`,
      };
    }
    const saved = state.calls[id];
    if (!saved.flow || !saved.consentPreamble || !saved.greeting) {
      throw new DemoError(409, "This call used an older prompt. Please call again.");
    }
    return structuredClone(saved);
  });
  const flow = call.flow!;
  const action = `${texmlBaseUrl()}/voice/selection`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response>`
    // Play the disclosure before accepting digits so an early press cannot
    // interrupt the caller's notice that pressing the key agrees to SMS.
    + openingPrompt(call.consentPreamble!)
    + `<Gather input="dtmf" numDigits="1" timeout="8" method="POST" action="${xmlEscape(action)}">`
    + `${sayXml(call.greeting!)}</Gather>`
    + `${sayXml(fillText(flow.noInputMessage, business, flow))}<Hangup/></Response>`;
}

export async function recordSelection(store: StateStore, business: Business, input: VoiceInput, now = new Date()) {
  const result = await store.transaction(business.id, state => {
    const call = state.calls[key(input.CallSid)];
    if (!call || call.caller !== input.From || call.called !== input.To
      || now.getTime() - Date.parse(call.at) > 30 * 60_000) {
      throw new DemoError(409, "No matching recent consent prompt");
    }
    if (!call.flow || !call.disclosureVersion || !call.flowId) {
      throw new DemoError(409, "This call used an older prompt. Please call again.");
    }
    const flow = call.flow;
    const digit = input.Digits || "";
    const option = Object.hasOwn(flow.options, digit) ? flow.options[digit] : undefined;
    if (!option || option.action === "say-and-hang-up") {
      const message = option?.action === "say-and-hang-up" ? option.message : flow.invalidOptionMessage;
      return { flow, message: fillText(message, business, flow) };
    }
    const consentId = key(`consent:${input.CallSid}`);
    if (!state.events[consentId]) {
      state.events[consentId] = now.toISOString();
      const callerKey = key(input.From);
      state.consents[callerKey] = {
        caller: input.From, called: input.To, callId: input.CallSid,
        consentedAt: now.toISOString(), disclosureVersion: call.disclosureVersion, disclosure: call.disclosure,
        flowId: call.flowId, key: digit, action: "consent-and-text",
      };
      // A new call does not silently override a carrier-level STOP.
      enqueue(state, "sms", input.From,
        introductoryText(business, flow, input.From),
        now.toISOString(), key(`intro:${input.CallSid}`));
      state.leads ||= {};
      const lead = state.leads[callerKey] ||= { originatingNumber: input.From };
      // A new press-1 inquiry starts booking even if this number booked a prior slot.
      lead.smsFlow = "awaiting_details";
      lead.offeredSlots = undefined;
      lead.appointment = undefined;
      const notification = enqueue(state, "email", input.From,
        `Press-1 phone inquiry\n${leadSummary(lead)}`, now.toISOString(), key(`call-notification:${input.CallSid}`));
      state.jobs[notification].lead = structuredClone(lead);
    }
    return { flow, message: fillText(state.optOuts[key(input.From)]
      ? flow.optedOutMessage : flow.consentSavedMessage, business, flow) };
  });
  return sayAndHangup(result.message, result.flow);
}

type MessagePayload = {
  id: string; messaging_profile_id: string; direction: string;
  from: { phone_number: string }; to: Array<{ phone_number: string; status?: string }>;
  text?: string; errors?: Array<{ code?: string }>;
};
export type MessagingEvent = { data: {
  id: string; event_type: string; occurred_at: string; payload: MessagePayload;
} };

const e164 = /^\+[1-9]\d{7,14}$/;
function phoneOf(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return e164.test(trimmed) ? trimmed : undefined;
  }
  if (value && typeof value === "object" && !Array.isArray(value)
    && typeof (value as { phone_number?: unknown }).phone_number === "string") {
    return phoneOf((value as { phone_number: string }).phone_number);
  }
  return undefined;
}
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

export function messagingInput(value: unknown): MessagingEvent {
  const root = asRecord(value);
  const d = asRecord(root?.data) || root;
  const p = asRecord(d?.payload) || asRecord(root?.payload);
  const eventType = typeof d?.event_type === "string" ? d.event_type
    : typeof d?.eventType === "string" ? d.eventType as string : "";
  const inbound = eventType === "message.received";
  const from = phoneOf(p?.from);
  const toValues = Array.isArray(p?.to) ? p.to : p?.to !== undefined ? [p.to] : [];
  const to = toValues.map(phoneOf).filter((n): n is string => Boolean(n)).slice(0, 8);
  const textRaw = p?.text ?? p?.body;
  const text = textRaw === undefined || textRaw === null ? undefined : String(textRaw);
  const id = typeof d?.id === "string" && d.id ? d.id
    : typeof p?.id === "string" ? p.id : "";
  const payloadId = typeof p?.id === "string" && p.id ? p.id : id;
  const occurred = typeof d?.occurred_at === "string" && Number.isFinite(Date.parse(d.occurred_at))
    ? d.occurred_at : new Date().toISOString();
  const profile = typeof p?.messaging_profile_id === "string" ? p.messaging_profile_id : "";
  const direction = typeof p?.direction === "string" ? p.direction
    : inbound ? "inbound" : "outbound";
  if (!id || id.length > 256 || !payloadId || payloadId.length > 256
    || !["message.received", "message.sent", "message.finalized"].includes(eventType)
    || !from || to.length < 1
    || (text !== undefined && text.length > 10_000)
    || (inbound ? direction !== "inbound" : direction !== "outbound")) {
    throw new DemoError(400, "Invalid messaging payload");
  }
  return {
    data: {
      id, event_type: eventType, occurred_at: occurred,
      payload: {
        id: payloadId, messaging_profile_id: profile, direction,
        from: { phone_number: from },
        to: to.map(phone_number => ({ phone_number })),
        text,
        errors: Array.isArray(p?.errors) ? p.errors as MessagePayload["errors"] : undefined,
      },
    },
  };
}

export async function recordMessage(store: StateStore, business: Business, event: MessagingEvent): Promise<{
  greetingMatched: boolean; jobQueued: boolean;
}> {
  const { data: d } = event, p = d.payload;
  const inbound = d.event_type === "message.received";
  const businessNumber = inbound
    ? (p.to.find(entry => entry.phone_number === business.number)?.phone_number || p.to[0].phone_number)
    : p.from.phone_number;
  if (business.number !== businessNumber) {
    throw new DemoError(400, "Business or messaging profile mismatch");
  }
  return store.transaction(business.id, state => {
    const none = { greetingMatched: false, jobQueued: false };
    const eventId = key(d.id), messageId = key(p.id);
    if (state.events[eventId]) return none;
    state.events[eventId] = d.occurred_at;
    const caller = inbound ? p.from.phone_number : p.to[0].phone_number;
    const callerKey = key(caller);
    if (inbound) {
      // A provider can redeliver the same message under another event ID.
      if (state.messages[messageId]) return none;
      const text = inboundText(p.text || "") || "[MMS received; attachments are not downloaded by this demo]";
      const keyword = text.toUpperCase();
      if (["STOP", "STOPALL", "STOP ALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"].includes(keyword)) {
        state.optOuts[callerKey] = d.occurred_at;
        if (state.consents[callerKey]) state.consents[callerKey].revokedAt = d.occurred_at;
        for (const job of Object.values(state.jobs)) {
          if (job.kind === "sms" && job.caller === caller && job.status === "pending") job.status = "suppressed";
        }
      } else if (["START", "UNSTOP"].includes(keyword)) {
        // A delayed START must not undo a newer STOP.
        if (!state.optOuts[callerKey] || Date.parse(d.occurred_at) > Date.parse(state.optOuts[callerKey])) {
          delete state.optOuts[callerKey];
          // Require the recorded voice consent as well as the provider's unblock.
          if (state.consents[callerKey]) delete state.consents[callerKey].revokedAt;
        }
      }
      const help = ["HELP", "INFO"].includes(keyword)
        ? `${business.name}: For help contact ${business.helpContact}. Reply STOP to opt out. Msg & data rates may apply.`
        : undefined;
      state.messages[messageId] = {
        direction: "inbound", caller, text, at: d.occurred_at, status: "received", helpResponse: help,
      };
      state.leads ||= {};
      const existingLead = state.leads[callerKey] || { originatingNumber: caller };
      const greeting = isGreeting(text);
      const greetingMatched = isGreetingOnly(text) || greeting;
      let jobQueued = false;
      const isControl = ["STOP", "STOPALL", "STOP ALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "START", "UNSTOP", "HELP", "INFO"].includes(keyword);
      let lead = isControl ? existingLead : updateLead(existingLead, text);
      const grantInquiry = () => {
        state.consents[callerKey] = {
          caller, called: business.number, callId: p.id, consentedAt: d.occurred_at,
          disclosure: "Customer initiated an inquiry by SMS; response limited to this inquiry.",
          disclosureVersion: "inbound-inquiry-v2", action: "inbound-inquiry",
        };
      };
      // An inbound greeting authorizes an inquiry response, not a marketing campaign.
      // A greeting never overrides STOP; only a newer explicit START can unblock.
      // Name+number with no prior HI still books: skip the opener and send slots.
      if (!isControl && !state.optOuts[callerKey] && lead.smsFlow === "awaiting_slot" && lead.offeredSlots?.length) {
        const slot = matchSlot(text, lead.offeredSlots);
        if (slot) {
          lead = {
            ...lead, smsFlow: "booked",
            appointment: { slotLabel: slot.label, at: slot.at, bookedAt: d.occurred_at },
          };
          enqueue(state, "sms", caller, bookingConfirmedText(slot), d.occurred_at, key(`inbound-booked:${p.id}`));
          jobQueued = true;
          const booked = enqueue(state, "email", caller, appointmentEmail(lead, slot),
            d.occurred_at, key(`appointment:${p.id}`));
          state.jobs[booked].lead = structuredClone(lead);
        }
      }
      if (!isControl && !jobQueued && !state.optOuts[callerKey]) {
        const parsed = parseNameAndNumber(text, lead, caller);
        const hasDetails = Boolean(parsed.customerName && parsed.preferredCallbackNumber);
        if (hasDetails) {
          lead = parsed;
          grantInquiry();
          const slots = offerSlots(new Date(d.occurred_at));
          lead = { ...lead, smsFlow: "awaiting_slot", offeredSlots: slots, appointment: undefined };
          enqueue(state, "sms", caller, slotPrompt(slots), d.occurred_at, key(`inbound-slots:${p.id}`));
          jobQueued = true;
        } else if (lead.smsFlow === "awaiting_details") {
          lead = parsed;
          enqueue(state, "sms", caller, unrecognizedReplyText, d.occurred_at, key(`inbound-nudge:${p.id}`));
          jobQueued = true;
        } else if (isGreetingOnly(text) || (greeting && lead.smsFlow !== "awaiting_slot")) {
          grantInquiry();
          lead = { ...lead, smsFlow: "awaiting_details", offeredSlots: undefined, appointment: undefined };
          enqueue(state, "sms", caller, inboundGreetingText, d.occurred_at, key(`inbound-intro:${p.id}`));
          jobQueued = true;
        } else if (lead.smsFlow === "awaiting_slot" && lead.offeredSlots?.length) {
          enqueue(state, "sms", caller, slotPrompt(lead.offeredSlots), d.occurred_at, key(`inbound-slots-repeat:${p.id}`));
          jobQueued = true;
        } else {
          grantInquiry();
          enqueue(state, "sms", caller, unrecognizedReplyText, d.occurred_at, key(`inbound-nudge:${p.id}`));
          jobQueued = true;
        }
      }
      state.leads[callerKey] = lead;
      if (help && !business.providerManagedHelp) {
        enqueue(state, "sms", caller, help, d.occurred_at, key(`help:${p.id}`));
      }
      // STOP/HELP are also saved and emailed; never expose these in public logs.
      const notification = enqueue(state, "email", caller,
        `Incoming SMS to ${business.name}\n${leadSummary(lead)}\nTo: ${business.number}\n`
        + `Received: ${d.occurred_at}\nMessage ID: ${p.id}\n\n${text}`,
        d.occurred_at, key(`notification:${p.id}`));
      state.jobs[notification].lead = structuredClone(lead);
      return { greetingMatched, jobQueued };
    } else {
      const current = state.messages[messageId];
      const status = typeof p.to[0].status === "string" ? p.to[0].status.slice(0, 100) : "unknown";
      const finalized = d.event_type === "message.finalized";
      if (!current?.finalized || finalized) {
        state.messages[messageId] = {
          direction: "outbound", caller, text: current?.text || p.text || "",
          at: d.occurred_at, status, finalized,
          errors: (Array.isArray(p.errors) ? p.errors : []).map(e => String(e?.code || "unknown").slice(0, 100)).slice(0, 20),
        };
      }
      if (finalized && !["delivered"].includes(status)) {
        const id = key(`delivery-failure:${p.id}`);
        if (!state.jobs[id]) enqueue(state, "email", caller,
          `SMS delivery update for ${business.name}\nMessage ID: ${p.id}\nRecipient: ${caller}\nStatus: ${status}\n`
          + "This is not proof of delivery. Review the Telnyx message detail record.",
          d.occurred_at, id);
      }
    }
    return none;
  });
}
