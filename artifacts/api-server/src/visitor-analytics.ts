import type { Express, Request } from "express";
import { timingSafeEqual, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { isIP } from "node:net";
import { put, list, get, del } from "@vercel/blob";

const derive = promisify(scrypt);
const prefix = () => "visitor-analytics/v1/" + (process.env.VERCEL_ENV === "production" ? "production/" : "preview/");
const routes = new Set(["/", "/commons", "/start", "/gravelink", "/checkout", "/other"]);
const actions = new Set(["request-meeting", "ai-front-desk", "workflow-automation", "company-knowledge", "private-ai", "commons", "navigation", "button", "link"]);
const idPattern = /^[a-f0-9-]{36}$/;
const today = () => new Date().toISOString().slice(0, 10);
const dayBefore = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const rate = new Map<string, { count: number; until: number }>();
function limited(key: string, max: number, ms: number) {
  const now = Date.now();
  if (rate.size > 10000) for (const [k, v] of rate) if (v.until < now) rate.delete(k);
  if (rate.size > 20000 && !rate.has(key)) return true;
  const val = rate.get(key);
  if (!val || val.until < now) { rate.set(key, {count:1, until:now+ms}); return false; }
  return ++val.count > max;
}
export function clientIp(req: Request) {
  // Only trust platform-supplied headers on Vercel, never visitor-provided body fields.
  if (!process.env.VERCEL_ENV) return null;
  const ip = String(req.get("x-vercel-forwarded-for") || req.get("x-real-ip") || "").split(",")[0].trim();
  return isIP(ip) ? ip : null;
}
export function network(req: Request) {
  const ip = clientIp(req);
  if (ip && isIP(ip) === 4) return ip.split(".").slice(0,3).join(".") + ".0/24";
  return null;
}
function geoValue(value: string | undefined, max = 80) {
  if (!value) return null;
  try { value = decodeURIComponent(value); } catch {}
  const label = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
  return label || null;
}
export function geography(req: Request) {
  if (!process.env.VERCEL_ENV) return { country:null, region:null, city:null };
  const country = geoValue(req.get("x-vercel-ip-country"), 2)?.toUpperCase();
  return { country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    region:geoValue(req.get("x-vercel-ip-country-region"), 16), city:geoValue(req.get("x-vercel-ip-city")) };
}
function sameOrigin(req: Request) {
  const origin = req.get("origin");
  try { return !!origin && new URL(origin).host === req.get("host") && new URL(origin).protocol === "https:"; }
  catch { return false; }
}
function count(input: unknown, maximum: number) {
  return typeof input === "number" && Number.isFinite(input) ? Math.min(maximum, Math.max(0, Math.floor(input))) : 0;
}
export function sanitize(body: any) {
  if (!body || (body.mode !== "automatic" && body.consent !== true) || body.consent === false || !idPattern.test(body.session) || !idPattern.test(body.visit) || !routes.has(body.path)) return null;
  const clicks: Record<string, number> = {};
  for (const key of actions) { const n = count(body.clicks?.[key], 100); if (n) clicks[key] = n; }
  const source = ["direct","search","social","referral"].includes(body.source) ? body.source : "direct";
  return { session:body.session as string, visit:body.visit as string, path:body.path as string, seconds:count(body.seconds, 7200), clicks, source };
}
async function authorized(email: unknown, password: unknown) {
  const [salt, expected] = (process.env.VISITOR_ANALYTICS_PASSWORD_HASH || "").split(":");
  if (!/^[0-9a-f]{48}$/.test(salt || "") || !/^[0-9a-f]{128}$/.test(expected || "")) return false;
  if (typeof password !== "string" || password.length > 256 || typeof email !== "string") return false;
  const actual = await derive(password, salt, 64) as Buffer;
  return timingSafeEqual(actual, Buffer.from(expected, "hex")) && email.trim().toLowerCase() === "admin@thankyousomuch.ai";
}
type Entry = NonNullable<ReturnType<typeof sanitize>> & { at: string; network: string | null; ip?: string | null; country?: string | null; region?: string | null; city?: string | null; device: string };
const uniq = (items: string[]) => [...new Set(items)];
const idsFrom = (paths: string[]) => uniq(paths.flatMap(path => {
  const match = /\/([a-f0-9-]{36})-[a-f0-9-]{36}\.json$/.exec(path);
  return match ? [match[1]] : [];
}));
type Day = {date:string; ids:string[]; incomplete:boolean; unavailable:boolean};
export function trend(days: Day[]) {
  const daily = days.slice(0,7).reverse().map(d=>({date:d.date,visitors:d.unavailable?null:d.ids.length,partial:d.incomplete}));
  const weekly = [];
  for (let i=0;i<28;i+=7) {
    const group=days.slice(i,i+7);
    weekly.unshift({start:group.at(-1)?.date,end:group[0]?.date,visitors:group.some(d=>d.unavailable)?null:uniq(group.flatMap(d=>d.ids)).length,partial:group.some(d=>d.incomplete)});
  }
  const avg=(v:Array<{visitors:number|null}>)=>v.some(x=>x.visitors===null)?null:Math.round(v.reduce((n,x)=>n+(x.visitors||0),0)/Math.max(1,v.length)*10)/10;
  return {daily,weekly,averagePerDay:avg(daily),averagePerWeek:avg(weekly)};
}
export function summarize(rows: Entry[]) {
  const pages: Record<string, number> = {}, clicks: Record<string, number> = {}, sources: Record<string, number> = {}, devices: Record<string, number> = {};
  const countries: Record<string,number> = Object.create(null), cities: Record<string,number> = Object.create(null), acquisition: Record<string,number> = Object.create(null);
  const seen = new Set<string>();
  let seconds=0;
  for (const row of [...rows].sort((a,b)=>b.at.localeCompare(a.at))) {
    if (seen.has(row.session)) continue; seen.add(row.session);
    const country = row.country || "Unknown";
    const city = row.city ? [row.city,row.region,row.country].filter(Boolean).join(", ") : "Unknown";
    countries[country]=(countries[country]||0)+1; cities[city]=(cities[city]||0)+1;
    acquisition[row.source]=(acquisition[row.source]||0)+1;
  }
  for (const row of rows) {
    pages[row.path] = (pages[row.path] || 0) + 1;
    sources[row.source] = (sources[row.source] || 0) + 1;
    devices[row.device] = (devices[row.device] || 0) + 1;
    seconds += row.seconds;
    for (const [key, n] of Object.entries(row.clicks)) clicks[key] = (clicks[key] || 0) + n;
  }
  return { sessions: new Set(rows.map(row=>row.session)).size, views:rows.length, averageSeconds:rows.length ? Math.round(seconds/rows.length) : 0, pages, clicks, sources, devices, countries, cities, acquisition,
    recent:rows.sort((a,b)=>b.at.localeCompare(a.at)).slice(0,100).map(({at,path,seconds,network,ip,country,region,city,device,source})=>({at,path,seconds,network,ip:ip && isIP(ip) ? ip : null,country,region,city,device,source})) };
}
export function mountVisitorAnalytics(app: Express) {
  app.post("/api/visitor-analytics", async (req,res) => {
    res.set("Cache-Control","no-store");
    if (!sameOrigin(req)) return res.status(403).end();
    if (req.get("Sec-GPC") === "1" || req.get("DNT") === "1") return res.status(204).end();
    if (!process.env.VISITOR_ANALYTICS_PASSWORD_HASH || !process.env.BLOB_READ_WRITE_TOKEN) return res.status(503).end();
    const data = sanitize(req.body);
    if (!data) return res.status(400).end();
    const net = network(req);
    if (limited("collect:"+(net||"unknown"),180,60000)) return res.status(429).end();
    const ua=req.get("user-agent") || "";
    const entry: Entry = {...data, at:new Date().toISOString(), network:net, ip:clientIp(req), ...geography(req), device:/bot|crawler|spider/i.test(ua)?"bot":/mobile|android|iphone/i.test(ua)?"mobile":"desktop"};
    try {
      await put(prefix()+today()+"/"+data.session+"-"+data.visit+".json",JSON.stringify(entry),{access:"private",addRandomSuffix:false,allowOverwrite:true,contentType:"application/json",cacheControlMaxAge:60,abortSignal:AbortSignal.timeout(8000)});
      return res.status(204).end();
    } catch { return res.status(503).end(); }
  });
  app.post("/api/admin/visitor-analytics", async (req,res) => {
    res.set("Cache-Control","private, no-store");
    if (!sameOrigin(req)) return res.status(403).json({error:"access_denied"});
    if (limited("login:"+(network(req)||"unknown"),8,60000)) return res.status(429).json({error:"try_again_later"});
    if (!process.env.VISITOR_ANALYTICS_PASSWORD_HASH || !process.env.BLOB_READ_WRITE_TOKEN) return res.status(503).json({error:"not_configured"});
    if (!(await authorized(req.body?.email,req.body?.password))) return res.status(401).json({error:"access_denied"});
    try {
      const dayLists = [];
      // List filenames (not contents) for 28 days; unique anonymous tab sessions
      // can be counted from filenames without downloading 28 days of visits.
      for(let offset=0;offset<28;offset+=7){
        const batch=await Promise.all(Array.from({length:7},(_,j)=>dayBefore(offset+j)).map(async date=>{
          try {
            const page=await list({prefix:prefix()+date+"/",limit:1000,abortSignal:AbortSignal.timeout(8000)});
            return {date,ids:idsFrom(page.blobs.map(b=>b.pathname)),incomplete:page.hasMore,unavailable:false,blobs:page.blobs};
          } catch {return {date,ids:[],incomplete:true,unavailable:true,blobs:[]};}
        }));
        dayLists.push(...batch);
      }
      const recentDays=dayLists.slice(0,7);
      const blobs=recentDays.flatMap(d=>d.blobs.slice(0,100));
      const truncated=recentDays.some(d=>d.incomplete||d.unavailable||d.blobs.length>100)||blobs.length>500;
      const rows: Entry[] = []; let unread=0;
      for(let i=0;i<Math.min(blobs.length,500);i+=20) {
        await Promise.all(blobs.slice(i,i+20).map(async blob=>{
          try { const file=await get(blob.pathname,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(8000)});
            if(file?.statusCode===200){ const raw=await new Response(file.stream).json(); if(raw && routes.has(raw.path) && raw.clicks && typeof raw.seconds==="number") rows.push(raw);else unread++; }
            else unread++;
          }catch{unread++;}
        }));
      }
      // Scopes physical retention to this analytics namespace only, on dashboard access.
      let cleanupPending = false;
      try {const old = await list({prefix:prefix(),limit:100,abortSignal:AbortSignal.timeout(8000)});
        const expired = old.blobs.filter(b=>b.pathname.slice(prefix().length,prefix().length+10)<dayBefore(30));
        if(expired.length) await del(expired.map(b=>b.pathname),{abortSignal:AbortSignal.timeout(8000)});
        cleanupPending = old.hasMore;
      } catch {cleanupPending=true;}
      return res.json({...summarize(rows),traffic:trend(dayLists),truncated,unread,cleanupPending,windowDays:7});
    } catch {return res.status(503).json({error:"report_unavailable"});}
  });
}
