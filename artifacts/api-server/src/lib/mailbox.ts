import { randomBytes } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";

export type MailFolder = "inbox" | "sent" | "drafts";
export type MailCredentials = { user: string; pass: string };

const credentialContext = new AsyncLocalStorage<MailCredentials>();
const defaultCredentials = (): MailCredentials => credentialContext.getStore() || {
  user: process.env.MCP_MAILBOX_USER?.trim() || "admin@thankyousomuch.ai",
  pass: "",
};

export function withMailboxCredentials<T>(credentials: MailCredentials, action: () => Promise<T>): Promise<T> {
  return credentialContext.run(credentials, action);
}

function imapClient(): ImapFlow {
  const host = process.env.MCP_IMAP_HOST?.trim() || "mail.privateemail.com";
  const port = Number(process.env.MCP_IMAP_PORT || 993);
  const { user, pass } = defaultCredentials();
  if (!user || !pass || !Number.isInteger(port)) {
    throw new Error("Namecheap mailbox settings are not configured");
  }
  return new ImapFlow({ host, port, secure: port === 993, auth: { user, pass }, logger: false });
}

async function withMailbox<T>(action: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = imapClient();
  try {
    await client.connect();
    return await action(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

async function folderPath(client: ImapFlow, folder: MailFolder): Promise<string> {
  const configured = {
    inbox: process.env.MCP_IMAP_INBOX_FOLDER?.trim() || "INBOX",
    sent: process.env.MCP_IMAP_SENT_FOLDER?.trim(),
    drafts: process.env.MCP_IMAP_DRAFTS_FOLDER?.trim(),
  }[folder];
  const folders = await client.list();
  if (configured && folders.some((item) => item.path.toLowerCase() === configured.toLowerCase())) return configured;
  const marker = folder === "inbox" ? "\\inbox" : folder === "sent" ? "\\sent" : "\\drafts";
  const special = folders.find((item) => String(item.specialUse || "").toLowerCase().includes(marker));
  if (special) return special.path;
  const fallback = folder === "inbox" ? "INBOX" : folder === "sent" ? "Sent" : "Drafts";
  if (folders.some((item) => item.path.toLowerCase() === fallback.toLowerCase())) return fallback;
  throw new Error(`Namecheap ${folder} folder was not found`);
}

function addressList(addresses: { name?: string; address?: string }[] | undefined): string[] {
  return (addresses || []).map((item) => item.name ? `${item.name} <${item.address || ""}>` : item.address || "");
}

function parsedAddressList(value: any): string[] {
  const entries = Array.isArray(value) ? value.flatMap((item) => item.value || []) : value?.value || [];
  return addressList(entries);
}

function messageSummary(message: any, folder: MailFolder) {
  return {
    uid: message.uid,
    folder,
    from: addressList(message.envelope?.from),
    to: addressList(message.envelope?.to),
    subject: message.envelope?.subject || "",
    date: message.internalDate?.toISOString?.() || null,
    message_id: message.envelope?.messageId || null,
    unread: !message.flags?.has("\\Seen"),
  };
}

export async function listFolders() {
  return withMailbox(async (client) => {
    const folders = await client.list();
    return folders.map((item) => ({ path: item.path, name: item.name, special_use: item.specialUse || null }));
  });
}

export async function listMessages({
  folder,
  limit = 50,
  cursor,
  query,
}: {
  folder: MailFolder;
  limit?: number;
  cursor?: string;
  query?: string;
}) {
  return withMailbox(async (client) => {
    const path = await folderPath(client, folder);
    const lock = await client.getMailboxLock(path);
    try {
      const searchQuery = query?.trim() ? { text: query.trim().slice(0, 200) } : { all: true };
      const found = await client.search(searchQuery, { uid: true });
      const allUids = Array.isArray(found) ? found : [];
      const before = cursor ? Number(cursor) : Number.POSITIVE_INFINITY;
      if (!Number.isFinite(before) && before !== Number.POSITIVE_INFINITY) throw new Error("Invalid cursor");
      const matching = allUids.filter((uid) => uid < before).sort((a, b) => b - a);
      const uids = matching.slice(0, Math.min(100, Math.max(1, limit)));
      const messages = [];
      if (uids.length) {
        for await (const message of client.fetch(uids.join(","), { uid: true, envelope: true, flags: true, internalDate: true }, { uid: true })) {
          messages.push(messageSummary(message, folder));
        }
      }
      messages.sort((a, b) => b.uid - a.uid);
      const hasMore = matching.length > uids.length;
      return {
        folder,
        total: allUids.length,
        messages,
        has_more: hasMore,
        next_cursor: hasMore && uids.length ? String(uids[uids.length - 1]) : null,
      };
    } finally {
      lock.release();
    }
  });
}

export async function getMessage(folder: MailFolder, uid: number) {
  return withMailbox(async (client) => {
    const path = await folderPath(client, folder);
    const lock = await client.getMailboxLock(path);
    try {
      const downloaded = await client.download(uid, undefined, { uid: true });
      if (!downloaded.content) throw new Error("Message content was empty");
      const parsed = await simpleParser(downloaded.content);
      return {
        uid,
        folder,
        from: addressList(parsed.from?.value),
        to: parsedAddressList(parsed.to),
        cc: parsedAddressList(parsed.cc),
        subject: parsed.subject || "",
        date: parsed.date?.toISOString() || null,
        message_id: parsed.messageId || null,
        in_reply_to: parsed.inReplyTo || null,
        body_text: (parsed.text || "").slice(0, 12000),
        truncated: (parsed.text || "").length > 12000,
      };
    } finally {
      lock.release();
    }
  });
}

async function renderMessage(options: Record<string, unknown>): Promise<Buffer> {
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
  try {
    const result = await transport.sendMail(options as never);
    const raw = (result as unknown as { message?: Buffer }).message;
    if (!raw) throw new Error("Could not build email message");
    return raw;
  } finally {
    transport.close();
  }
}

async function appendSent(raw: Buffer) {
  await withMailbox(async (client) => {
    const path = await folderPath(client, "sent");
    await client.append(path, raw, ["\\Seen"]);
  });
}

export async function saveDraft({
  to,
  subject,
  body,
  replaceUid,
}: {
  to?: string;
  subject: string;
  body: string;
  replaceUid?: number;
}) {
  const raw = await renderMessage({ from: defaultCredentials().user, to, subject, text: body });
  return withMailbox(async (client) => {
    const path = await folderPath(client, "drafts");
    const lock = await client.getMailboxLock(path);
    try {
      if (replaceUid) await client.messageDelete(replaceUid, { uid: true });
      const result = await client.append(path, raw, ["\\Draft"]);
      return { saved: true, replaced_uid: replaceUid || null, uid: result && typeof result === "object" ? result.uid || null : null, folder: path };
    } finally {
      lock.release();
    }
  });
}

export async function deleteDraft(uid: number) {
  return withMailbox(async (client) => {
    const path = await folderPath(client, "drafts");
    const lock = await client.getMailboxLock(path);
    try {
      await client.messageDelete(uid, { uid: true });
      return { deleted: true, uid, folder: path };
    } finally {
      lock.release();
    }
  });
}

export async function sendMessage({
  to,
  subject,
  body,
  inReplyTo,
  references,
}: {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  references?: string;
}) {
  const host = process.env.MCP_SMTP_HOST?.trim() || "mail.privateemail.com";
  const port = Number(process.env.MCP_SMTP_PORT || 465);
  const credentials = defaultCredentials();
  const { user, pass } = credentials;
  if (!user || !pass) throw new Error("Namecheap SMTP settings are not configured");
  const from = user;
  const message = {
    from,
    to,
    subject,
    text: body,
    messageId: `<${randomBytes(16).toString("hex")}@thankyousomuch.ai>`,
    ...(inReplyTo ? { inReplyTo } : {}),
    ...(references ? { references } : {}),
  };
  const raw = await renderMessage(message);
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: process.env.MCP_SMTP_SECURE === "false" ? false : port === 465,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    tls: { minVersion: "TLSv1.2" },
  });
  try {
    const result = await transport.sendMail(message);
    let archived = false;
    try {
      await appendSent(raw);
      archived = true;
    } catch (error) {
      console.error("[mcp-mail] sent copy could not be archived", error);
    }
    return { sent: true, archived, message_id: result.messageId, to };
  } finally {
    transport.close();
  }
}

export async function replyToMessage(folder: MailFolder, uid: number, body: string) {
  const original = await getMessage(folder, uid);
  const candidates = folder === "inbox" ? original.from : original.to;
  const recipient = candidates[0]?.match(/<([^>]+)>/)?.[1] || candidates[0];
  if (!recipient) throw new Error("Message has no reply address");
  const subject = /^re:/i.test(original.subject) ? original.subject : `Re: ${original.subject || "(no subject)"}`;
  const messageId = original.message_id || undefined;
  return sendMessage({ to: recipient, subject, body, inReplyTo: messageId, references: messageId });
}

export async function moveMessage(folder: MailFolder, uid: number, destination: MailFolder) {
  return withMailbox(async (client) => {
    const from = await folderPath(client, folder);
    const to = await folderPath(client, destination);
    const lock = await client.getMailboxLock(from);
    try {
      await client.messageMove(uid, to, { uid: true });
      return { moved: true, uid, from, to };
    } finally {
      lock.release();
    }
  });
}

export async function verifyMailboxLogin(user: string, pass: string): Promise<void> {
  const host = process.env.MCP_IMAP_HOST?.trim() || "mail.privateemail.com";
  const port = Number(process.env.MCP_IMAP_PORT || 993);
  const client = new ImapFlow({ host, port, secure: port === 993, auth: { user, pass }, logger: false });
  try {
    await client.connect();
  } finally {
    await client.logout().catch(() => client.close());
  }
}

export async function trashMessage(folder: MailFolder, uid: number) {
  return withMailbox(async (client) => {
    const folders = await client.list();
    const trash = folders.find((item) => String(item.specialUse || "").toLowerCase().includes("\\trash"))
      || folders.find((item) => /^(trash|deleted items)$/i.test(item.name));
    if (!trash) throw new Error("Namecheap Trash folder was not found");
    const source = await folderPath(client, folder);
    const lock = await client.getMailboxLock(source);
    try {
      await client.messageMove(uid, trash.path, { uid: true });
      return { moved_to_trash: true, uid, from: source, to: trash.path };
    } finally {
      lock.release();
    }
  });
}