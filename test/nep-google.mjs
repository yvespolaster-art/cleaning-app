// Google Apps Script nagebootst in het geheugen: Sheet, eigenschappen, cache, mail en internet. Voor de tests en de lokale testserver.
import {readFileSync} from "node:fs";
import {createHash, randomUUID} from "node:crypto";
import vm from "node:vm";

const plat = v => typeof v === "string" && v.startsWith("'") ? v.slice(1) : v;
class Blad {
  constructor(naam) { this.naam = naam; this.d = []; }
  getLastRow() { return this.d.length; }
  getLastColumn() { return Math.max(0, ...this.d.map(r => r.length)); }
  getDataRange() { const b = this.getLastColumn(); return {getValues: () => this.d.length ? this.d.map(r => [...r, ...Array(b - r.length).fill("")]) : [[""]]}; }
  appendRow(r) { this.d.push(r.map(plat)); }
  deleteRow(n) { this.d.splice(n - 1, 1); }
  clearContents() { this.d = []; }
  setFrozenRows() {} setColumnWidth() {} hideSheet() {}
  getRange(r, k, n = 1, m = 1) {
    if (typeof r === "string") { const [, a, b] = r.match(/^B(\d+):B(\d+)$/); return this.getRange(+a, 2, b - a + 1, 1); }
    const blad = this, z = {
      getValues: () => Array.from({length: n}, (_, i) => Array.from({length: m}, (_, j) => blad.d[r - 1 + i]?.[k - 1 + j] ?? "")),
      getValue: () => blad.d[r - 1]?.[k - 1] ?? "",
      setValues(w) { w.forEach((rij, i) => { const x = blad.d[r - 1 + i] ??= []; rij.forEach((v, j) => { while (x.length < k + j) x.push(""); x[k - 1 + j] = plat(v); }); }); return z; },
      setValue(v) { return z.setValues([[v]]); }, setFontWeight: () => z, setNumberFormat: () => z,
      clearContent() { return z.setValues(Array.from({length: n}, () => Array(m).fill(""))); },
    };
    return z;
  }
}
const W = v => v === null ? {nullValue: null} : typeof v === "boolean" ? {booleanValue: v} : typeof v === "number" ? {integerValue: String(v)} :
  v instanceof Date ? {timestampValue: v.toISOString()} : Array.isArray(v) ? {arrayValue: {values: v.map(W)}} : typeof v === "object" ? {mapValue: {fields: velden(v)}} : {stringValue: String(v)};
export const velden = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, W(v)]));

function sjabloon(tekst, t) {
  let code = "let __ = '';\n", rest = tekst, m;
  while ((m = rest.match(/<\?(!?=)?([\s\S]*?)\?>/))) {
    code += "__ += " + JSON.stringify(rest.slice(0, m.index)) + ";\n";
    code += m[1] ? "__ += " + (m[1] === "=" ? "esc" : "String") + "(" + m[2] + ");\n" : m[2] + "\n";
    rest = rest.slice(m.index + m[0].length);
  }
  code += "__ += " + JSON.stringify(rest) + "; return __;";
  const esc = v => String(v).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  return new Function("esc", ...Object.keys(t), code)(esc, ...Object.values(t));
}
function uitvoer(html) { const o = {html, title: "", setTitle(t) { o.title = t; return o; }, addMetaTag: () => o, getContent: () => o.html, getTitle: () => o.title, setWidth: () => o, setHeight: () => o}; return o; }

/** docs: Map pad -> gewone waarden (Firestore). wie: token -> {uid, email}. */
export function maakScript(bestanden, {docs = new Map(), wie = {}, eigenschappen = {}} = {}) {
  const w = {docs, wie, bladen: new Map(), mails: [], push: [], fout: false, lezingen: 0, cache: new Map(), props: new Map(Object.entries(eigenschappen)), log: []};
  const antw = (code, j) => ({getResponseCode: () => code, getContentText: () => JSON.stringify(j)});
  function haal(url, o = {}) {
    const body = o.payload ? JSON.parse(o.payload) : null;
    if (url.includes("accounts:lookup")) { const u = w.wie[body.idToken]; return u && (!u.key || url.includes(u.key)) ? antw(200, {users: [{localId: u.uid, email: u.email, emailVerified: true, displayName: u.email}]}) : antw(400, {}); }
    if (url.includes("messages:send")) { w.push.push(body.message); return antw(200, {}); }
    const m = url.match(/firestore\.googleapis\.com\/v1\/projects\/[^/]+\/databases\/\(default\)\/documents[/]?([^?]*)/);
    if (!m) throw new Error("Geen internet in de test: " + url);
    w.lezingen++;
    if (w.fout) return antw(503, {});
    const naam = p => "projects/p/databases/(default)/documents/" + p, pad = decodeURIComponent(m[1]);
    if (pad.startsWith(":") || pad.endsWith(":commit") || pad.endsWith(":runQuery")) return w.firestore ? w.firestore(pad, body, antw, naam) : antw(200, []);
    if (o.method === "patch") { w.docs.set(pad, {...w.docs.get(pad), __veld: body.fields}); return antw(200, {}); }
    if (pad.split("/").length % 2 === 0) return w.docs.has(pad) ? antw(200, {name: naam(pad), fields: velden(w.docs.get(pad))}) : antw(404, {});
    const lijst = [...w.docs].filter(([p]) => p.startsWith(pad + "/") && p.split("/").length === pad.split("/").length + 1);
    return antw(200, lijst.length ? {documents: lijst.map(([p, d]) => ({name: naam(p), fields: velden(d)}))} : {});
  }
  const boek = {getSheetByName: n => w.bladen.get(n) ?? null, insertSheet(n) { const b = new Blad(n); w.bladen.set(n, b); return b; }, getUrl: () => "test"};
  const slot = {waitLock() {}, tryLock: () => true, releaseLock() {}};
  const props = {getProperty: k => w.props.get(k) ?? null, setProperty: (k, v) => { if (String(v).length > 9000) throw new Error("Eigenschap te lang"); w.props.set(k, String(v)); },
    deleteProperty: k => w.props.delete(k), getProperties: () => Object.fromEntries(w.props)};
  const cache = {get: k => w.cache.get(k) ?? null, put: (k, v) => w.cache.set(k, v), remove: k => w.cache.delete(k)};
  const map = bestanden[0].replace(/[^/\\]+$/, "");
  const omgeving = {
    SpreadsheetApp: {getActive: () => boek}, LockService: {getScriptLock: () => slot, getDocumentLock: () => slot},
    PropertiesService: {getScriptProperties: () => props}, CacheService: {getScriptCache: () => cache},
    MailApp: {sendEmail: (...a) => w.mails.push(a.length === 1 ? a[0] : {to: a[0], subject: a[1], body: a[2]}), getRemainingDailyQuota: () => 100},
    UrlFetchApp: {fetch: haal, fetchAll: l => l.map(x => haal(x.url, x))}, ScriptApp: {getOAuthToken: () => "script", getProjectTriggers: () => []},
    LanguageApp: {translate: t => t}, Session: {getScriptTimeZone: () => "Europe/Brussels", getActiveUser: () => ({getEmail: () => ""}), getEffectiveUser: () => ({getEmail: () => "x"})},
    ContentService: {MimeType: {JSON: 1}, createTextOutput: t => ({t, setMimeType() { return this; }})},
    HtmlService: {createHtmlOutput: uitvoer, createTemplate: h => { const t = {}; Object.defineProperty(t, "evaluate", {enumerable: false, value: () => uitvoer(sjabloon(h, t))}); return t; },
      createTemplateFromFile: n => omgeving.HtmlService.createTemplate(readFileSync(map + n + ".html", "utf8"))},
    Utilities: {DigestAlgorithm: {MD5: "md5", SHA_256: "sha256"}, Charset: {UTF_8: 1}, sleep() {}, getUuid: randomUUID,
      computeDigest: (a, t) => [...createHash(a).update(t).digest()], base64EncodeWebSafe: b => Buffer.from(b).toString("base64url"),
      formatDate: (d, z, p) => { const f = Object.fromEntries(new Intl.DateTimeFormat("nl-BE", {timeZone: z, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).formatToParts(d).map(x => [x.type, x.value]));
        return p.replace("yyyy", f.year).replace("MM", f.month).replace("dd", f.day).replace("HH", f.hour).replace("mm", f.minute); }},
    console: {log: (...a) => w.log.push(a.join(" ")), error: (...a) => w.log.push(a.join(" "))},
  };
  const code = bestanden.map(b => readFileSync(b, "utf8")).join("\n");
  // Elke oproep start bij Google een verse uitvoering: globale variabelen beginnen opnieuw, Sheet en cache blijven.
  w.vers = () => { const c = vm.createContext({...omgeving}); vm.runInContext(code, c); return c; };
  w.get = p => { const r = w.vers().doGet({parameter: p}); return r.t !== undefined ? JSON.parse(r.t) : r; };
  w.post = b => { const r = w.vers().doPost({postData: {contents: JSON.stringify(b)}}); try { return JSON.parse(r.t); } catch { return r.t; } };
  w.zet = (site, d) => { if (d) docs.set("siteSchakelaars/" + site, {uit: [], totA: null, totC: null, maxQr: -1, ...d}); else docs.delete("siteSchakelaars/" + site); w.cache.delete("siteSchakelaars"); };
  return w;
}
