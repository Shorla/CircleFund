// Circlefund: a tiny self-hostable app for friends-and-family fundraisers.
// No dependencies. Data lives in one JSON file. Needs Node 18+.
import crypto from "node:crypto";

const PORT = process.env.PORT || 3000;
const SECURE = process.env.COOKIE_SECURE !== "0"; // Netlify serves https
let db = { users: {}, campaigns: {}, sessions: {}, tokens: {} }, dirty = false;
const save = () => { dirty = true; };
const setDb = d => { db = d; db.tokens ||= {}; dirty = false; };
const getDb = () => db;
const isDirty = () => dirty;
const BASE = process.env.BASE_URL || process.env.URL || `http://localhost:${PORT}`;
const KEY = crypto.createHash("sha256").update(process.env.APP_SECRET || "").digest();
const enc = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", KEY, iv), e = Buffer.concat([c.update(t, "utf8"), c.final()]); return [iv, c.getAuthTag(), e].map(x => x.toString("hex")).join("."); };
const dec = t => { try { const [iv, tag, e] = t.split(".").map(x => Buffer.from(x, "hex")), d = crypto.createDecipheriv("aes-256-gcm", KEY, iv); d.setAuthTag(tag); return Buffer.concat([d.update(e), d.final()]).toString(); } catch { return ""; } };
// Email goes out through Resend (https://resend.com). Without RESEND_API_KEY the message is printed to the server log.
const mail = async (to, subject, html) => {
  if (!process.env.RESEND_API_KEY) { console.log("[mail not configured]", to, subject, (html.match(/https?:\/\/[^"]+/g) || []).join(" ")); return; }
  try { await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: "Bearer " + process.env.RESEND_API_KEY, "content-type": "application/json" }, body: JSON.stringify({ from: process.env.MAIL_FROM, to, subject, html }) }); } catch (e) { console.error(e); }
};
const token = (email, kind, hrs) => { const t = crypto.randomBytes(24).toString("hex"); db.tokens[t] = { email, kind, exp: Date.now() + hrs * 36e5 }; save(); return t; };
const accentOf = c => /^#[0-9a-f]{6}$/i.test(c.accent || "") ? c.accent : "#6B3FA0";
async function payInit(c, slug, g) {
  try { const r = await fetch("https://api.paystack.co/transaction/initialize", { method: "POST", headers: { authorization: "Bearer " + dec(c.paystack), "content-type": "application/json" }, body: JSON.stringify({ email: g.email, amount: g.amount * 100, reference: g.id, callback_url: `${BASE}/c/${slug}/paid` }) }); const j = await r.json(); return j.status ? j.data.authorization_url : ""; } catch { return ""; }
}
async function payVerify(c, g) {
  try { const r = await fetch("https://api.paystack.co/transaction/verify/" + g.id, { headers: { authorization: "Bearer " + dec(c.paystack) } }); const j = await r.json(); return !!(j.status && j.data.status === "success" && j.data.amount === g.amount * 100); } catch { return false; }
}
const receipt = (c, g) => g.email && mail(g.email, "Your gift to " + c.title, `<p>Hi ${esc(g.name)}, your gift of ${naira(g.amount)} to "${esc(c.title)}" has been received.</p><p>${esc(c.thanks)}</p>`);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const naira = n => "\u20A6" + Number(n).toLocaleString("en-NG");
const raised = c => c.start + c.gifts.filter(g => g.ok).reduce((a, g) => a + g.amount, 0);

// very small per-IP rate limit
const hits = new Map();
const tooMany = (k, max) => { const now = Date.now(), a = (hits.get(k) || []).filter(t => now - t < 60000); a.push(now); hits.set(k, a); return a.length > max; };

const CSS = `:root{--p:#6B3FA0;--b:#2D6DB5;--bg:#faf7fd;--c:#fff;--t:#241a33;--m:#6a5f78;--l:#e4dcef;--s:#f0e9f8}
@media(prefers-color-scheme:dark){:root{--p:#8a5cc7;--b:#5b9be0;--bg:#16111d;--c:#211a2d;--t:#f1ecf8;--m:#b3a8c3;--l:#3a2f4b;--s:#2c2240}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--t);font:17px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:600px;margin:0 auto;padding:22px 18px 60px}h1{font-size:2rem;line-height:1.1;margin:.2em 0 .4em;letter-spacing:-.02em}h2{margin:.2em 0}
nav{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}nav a,a{color:var(--b)}
.card{background:var(--c);border:1px solid var(--l);border-radius:18px;padding:20px 18px;margin:16px 0}
label{display:block;font-weight:600;margin:14px 0 6px}small,.m{color:var(--m);font-weight:400}
input,textarea,select{width:100%;font:inherit;padding:12px;border-radius:12px;border:2px solid var(--l);background:var(--bg);color:var(--t)}
input[type=checkbox],input[type=radio]{width:auto}textarea{min-height:90px}
button,.btn{display:block;width:100%;font:inherit;font-weight:600;padding:14px;border-radius:14px;border:0;background:var(--p);color:#fff;cursor:pointer;text-align:center;text-decoration:none;margin-top:14px}
.btn.g{background:#1d8f4f}.sm{display:inline-block;width:auto;padding:8px 14px;margin:0;font-size:.9rem}
.chips{display:grid;grid-template-columns:1fr 1fr;gap:10px}.chips label{margin:0}.chips input{position:absolute;opacity:0}
.chips span{display:block;text-align:center;font-weight:700;font-size:1.25rem;padding:15px 6px;border:2px solid var(--l);border-radius:14px;cursor:pointer}
.chips input:checked+span,.chips input:focus-visible+span{border-color:var(--p);background:var(--s);color:var(--p)}
.bar{height:12px;border-radius:9px;background:var(--l);overflow:hidden;margin:8px 0}.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--p),var(--b))}
.chk{display:flex;gap:10px;font-weight:400;align-items:flex-start}.chk input{margin-top:5px}
.err{color:#b3261e;font-weight:600}.row{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--l)}
table{width:100%;border-collapse:collapse;font-size:.92rem}td,th{padding:8px 4px;border-bottom:1px solid var(--l);text-align:left;vertical-align:top}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}`;

const page = (title, body, user) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>
<nav><a href="/"><b>Circlefund</b></a><span>${user ? `<a href="/dashboard">My fundraisers</a> <form method="post" action="/logout" style="display:inline"><button class="sm" style="background:none;color:var(--m)">Log out</button></form>` : `<a href="/login">Log in</a>`}</span></nav>${body}</main></body></html>`;

const parseCookie = req => (req.headers.cookie || "").match(/sid=([a-f0-9]{64})/)?.[1];
const me = req => { const s = db.sessions[parseCookie(req)]; return s && db.users[s] ? { email: s, ...db.users[s] } : null; };
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString("hex");
const body = req => new Promise((ok, no) => { let d = ""; req.on("data", c => { d += c; if (d.length > 30000) { no(new Error("big")); req.destroy(); } }); req.on("end", () => ok(Object.fromEntries(new URLSearchParams(d)))); });
const digits = s => String(s || "").replace(/\D/g, "");
const num = s => Math.max(0, Math.round(Number(s) || 0));

const authForm = (mode, err = "") => `<div class="card"><h2>${mode === "signup" ? "Start your fundraiser" : "Log in"}</h2><p class="err">${esc(err)}</p>
<form method="post" action="/${mode}">${mode === "signup" ? `<label>Your name</label><input name="name" required>` : ""}
<label>Email</label><input name="email" type="email" required autocomplete="email"><label>Password <small>(8+ characters)</small></label><input name="password" type="password" minlength="8" required autocomplete="${mode === "signup" ? "new-password" : "current-password"}">
<button>${mode === "signup" ? "Create my account" : "Log in"}</button></form>
<p class="m">${mode === "signup" ? `Already have an account? <a href="/login">Log in</a>` : `New here? <a href="/signup">Create an account</a> &middot; <a href="/forgot">Forgot password?</a>`}</p></div>`;

function publicPage(slug, c, user) {
  const r = raised(c), pct = c.goal ? Math.min(100, Math.round(r / c.goal * 100)) : 0;
  const recent = c.gifts.filter(g => g.ok).slice(-5).reverse();
  return page(c.title, `<style>:root{--p:${accentOf(c)}}</style><h1>${esc(c.title)}</h1><p class="m" style="white-space:pre-line">${esc(c.story)}</p>
${c.goal ? `<div class="card"><b>${naira(r)} raised</b> <span class="m">of ${naira(c.goal)}</span><div class="bar"><i style="width:${pct}%"></i></div><small>${pct}% of the way there</small></div>` : ""}
<form class="card" method="post" action="/c/${slug}/give"><h2>Give a gift</h2><div class="chips">${c.amounts.map((a, i) => `<label><input type="radio" name="pick" value="${a}"${i === 0 ? " checked" : ""}><span>${naira(a)}</span></label>`).join("")}</div>
<label>Or type another amount <small>(naira)</small></label><input name="custom" type="number" min="100" inputmode="numeric">
<label>Your name</label><input name="name" required autocomplete="name"><label>Phone or WhatsApp <small>(optional)</small></label><input name="phone" type="tel" autocomplete="tel">
<label>Email <small>(optional)</small></label><input name="email" type="email" autocomplete="email"><label>A message <small>(optional)</small></label><textarea name="note"></textarea>
<label class="chk"><input type="checkbox" name="anon" value="1"><span>Keep my name private</span></label>
<label class="chk"><input type="checkbox" name="future" value="1"><span>You can reach me about future fundraising. I can say stop at any time.</span></label>
${c.paystack ? `<label>How would you like to pay?</label><label class="chk"><input type="radio" name="method" value="card" checked><span>Card or bank app online <small>(needs your email)</small></span></label><label class="chk"><input type="radio" name="method" value="bank"><span>Bank transfer</span></label>` : ""}<button>Continue</button></form>
${recent.length ? `<div class="card"><b>Recent gifts</b>${recent.map(g => `<div class="row"><span>${g.anon ? "Someone kind" : esc(g.name)}</span><b>${naira(g.amount)}</b></div>`).join("")}</div>` : ""}
${user?.email === c.owner ? `<p><a href="/dashboard/${slug}">Manage this fundraiser</a></p>` : ""}`, user);
}

function bankCard(c) {
  return [["Account number", c.number], ["Bank", c.bank], ["Account name", c.account]].map(([l, v]) =>
    `<div class="row"><div><small>${l}</small><br><b>${esc(v)}</b></div><button type="button" class="sm" onclick="navigator.clipboard.writeText(this.dataset.v);this.textContent='Copied'" data-v="${esc(v)}">Copy</button></div>`).join("");
}

function dash(slug, c, user, msg = "") {
  const f = (k, l, t = "text") => `<label>${l}</label><input name="${k}" type="${t}" value="${esc(c[k])}">`;
  return page("Manage " + c.title, `<h1>${esc(c.title)}</h1><p><a href="/c/${slug}">View public page</a> <span class="m">(share this link: /c/${slug})</span></p><p class="err">${esc(msg)}</p>
<form class="card" method="post" action="/dashboard/${slug}"><h2>Fundraiser details</h2>${f("title", "Title")}<label>Your story</label><textarea name="story">${esc(c.story)}</textarea>
<div class="two"><div>${f("goal", "Goal (naira)", "number")}</div><div>${f("start", "Already raised outside this app", "number")}</div></div>
<label>Suggested amounts <small>(commas, up to 6)</small></label><input name="amounts" value="${c.amounts.join(", ")}">
${f("whatsapp", "Your WhatsApp number (country code first)", "tel")}${f("bank", "Bank name")}${f("number", "Account number")}${f("account", "Account name")}<label>Theme colour</label><input name="accent" type="color" value="${accentOf(c)}"><label>Paystack secret key <small>(${c.paystack ? "card payments are ON. Leave blank to keep it" : "optional, turns on card payments"})</small></label><input name="paykey" type="password" autocomplete="off" placeholder="sk_live_...">${c.paystack ? `<label class="chk"><input type="checkbox" name="nopay" value="1"><span>Turn off card payments</span></label>` : ""}
<button>Save changes</button></form>
<div class="card"><h2>Gifts <a class="sm" style="float:right;color:var(--b)" href="/dashboard/${slug}/export.csv">Export CSV</a></h2><p class="m">Confirm a gift once you see it in your bank account. Only confirmed gifts count toward the bar.</p>
<table>${c.gifts.slice().reverse().map(g => `<tr><td><b>${esc(g.name)}</b><br><small>${esc(g.phone)} ${esc(g.email)}${g.future ? "<br>OK to contact again" : ""}${g.note ? "<br>" + esc(g.note) : ""}</small></td><td>${naira(g.amount)}</td>
<td>${g.ok ? "Confirmed" : `<form method="post" action="/dashboard/${slug}/confirm/${g.id}"><button class="sm">Confirm</button></form>`}</td></tr>`).join("") || `<tr><td class="m">No gifts yet.</td></tr>`}</table></div>`, user);
}

async function handle(req, res) {
  const send = (b, s = 200, h = {}) => { res.writeHead(s, { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin", ...h }); res.end(b); };
  const go = (to, h = {}) => { res.writeHead(303, { location: to, ...h }); res.end(); };
  try {
    const p = new URL(req.url, "http://x").pathname, m = req.method, user = me(req), ip = req.socket.remoteAddress;
    let a;
    if (m === "GET" && p === "/") return send(page("Circlefund", `<h1>Raise money from people who love you.</h1><p class="m">Make a page for your goal, share one link, and let friends give by bank transfer in under a minute. You keep a consent-based list of supporters for the future.</p>${user ? `<a class="btn" href="/dashboard">Go to my fundraisers</a>` : authForm("signup")}`, user));
    if (m === "GET" && (p === "/signup" || p === "/login")) return send(page("Circlefund", authForm(p.slice(1)), user));
    if (m === "POST" && (p === "/signup" || p === "/login")) {
      if (tooMany(ip + "auth", 10)) return send(page("Slow down", `<p class="err">Too many attempts. Try again in a minute.</p>`), 429);
      const f = await body(req), email = (f.email || "").trim().toLowerCase(), pw = f.password || "";
      let u = db.users[email];
      if (p === "/signup") {
        if (!/^\S+@\S+\.\S+$/.test(email) || pw.length < 8) return send(page("Circlefund", authForm("signup", "Use a valid email and a password of 8+ characters."), null), 400);
        if (u) return send(page("Circlefund", authForm("signup", "That email already has an account. Try logging in."), null), 400);
        const salt = crypto.randomBytes(16).toString("hex"); const mailOn = !!process.env.RESEND_API_KEY; u = db.users[email] = { name: (f.name || "").trim().slice(0, 80), salt, hash: hash(pw, salt), verified: !mailOn }; if (mailOn) mail(email, "Confirm your email", `<p>Welcome to Circlefund. <a href="${BASE}/verify/${token(email, "verify", 48)}">Confirm your email</a></p>`);
      } else if (!u || !crypto.timingSafeEqual(Buffer.from(hash(pw, u.salt)), Buffer.from(u.hash))) return send(page("Log in", authForm("login", "Wrong email or password."), null), 401);
      const sid = crypto.randomBytes(32).toString("hex"); db.sessions[sid] = email; save();
      return go("/dashboard", { "set-cookie": `sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${SECURE ? "; Secure" : ""}` });
    }
    if (m === "POST" && p === "/logout") { delete db.sessions[parseCookie(req)]; save(); return go("/", { "set-cookie": "sid=; Max-Age=0; Path=/" }); }

    if (m === "GET" && (a = p.match(/^\/verify\/([a-f0-9]{48})$/))) { const t = db.tokens[a[1]]; if (t?.kind === "verify" && t.exp > Date.now()) { db.users[t.email].verified = true; delete db.tokens[a[1]]; save(); return go("/dashboard"); } return send(page("Link expired", "<h1>That link has expired</h1>", user), 400); }
    if (p === "/forgot" && m === "GET") return send(page("Reset password", `<div class="card"><h2>Reset your password</h2><form method="post" action="/forgot"><label>Email</label><input name="email" type="email" required><button>Send reset link</button></form></div>`, user));
    if (p === "/forgot" && m === "POST") { if (tooMany(ip + "forgot", 5)) return send(page("Slow down", "<p class=err>Try again in a minute.</p>"), 429); const f = await body(req), e = (f.email || "").trim().toLowerCase(); if (db.users[e]) mail(e, "Reset your password", `<p><a href="${BASE}/reset/${token(e, "reset", 1)}">Choose a new password</a>. The link works for one hour.</p>`); return send(page("Check your email", "<h1>Check your email</h1><p>If that address has an account, a reset link is on its way.</p>", user)); }
    if (a = p.match(/^\/reset\/([a-f0-9]{48})$/)) {
      const t = db.tokens[a[1]]; if (t?.kind !== "reset" || t.exp < Date.now()) return send(page("Link expired", "<h1>That link has expired</h1><p><a href=/forgot>Ask for a new one</a></p>", user), 400);
      if (m === "GET") return send(page("New password", `<div class="card"><h2>Choose a new password</h2><form method="post"><label>New password</label><input name="password" type="password" minlength="8" required autocomplete="new-password"><button>Save password</button></form></div>`, user));
      const f = await body(req); if ((f.password || "").length < 8) return send(page("New password", "<p class=err>Use 8+ characters.</p>"), 400);
      const w = db.users[t.email], salt = crypto.randomBytes(16).toString("hex"); w.salt = salt; w.hash = hash(f.password, salt);
      for (const k in db.sessions) if (db.sessions[k] === t.email) delete db.sessions[k];
      delete db.tokens[a[1]]; save(); return go("/login");
    }
    if (a = p.match(/^\/c\/([a-z0-9-]+)(\/give|\/paid)?$/)) {
      const c = db.campaigns[a[1]]; if (!c) return send(page("Not found", "<h1>Fundraiser not found</h1>", user), 404);
      if (m === "GET" && !a[2]) return send(publicPage(a[1], c, user));
      if (m === "GET" && a[2] === "/paid") {
        const g = c.gifts.find(x => x.id === new URL(req.url, "http://x").searchParams.get("reference"));
        if (g && !g.ok && c.paystack && await payVerify(c, g)) { g.ok = true; g.paid = true; save(); receipt(c, g); }
        return send(page(c.title, `<style>:root{--p:${accentOf(c)}}</style>` + (g?.ok ? `<h1>Thank you, ${esc(g.name.split(" ")[0])}</h1><p>Your gift of ${naira(g.amount)} went through.</p><p>${esc(c.thanks)}</p>` : `<h1>Payment not completed</h1><p>No money was taken, or it is still processing.</p>`) + `<p><a href="/c/${a[1]}">Back to the fundraiser</a></p>`, user));
      }
      if (m === "POST" && a[2] === "/give") {
        if (tooMany(ip + "give", 15)) return send(page("Slow down", "<p class=err>Too many requests. Try again in a minute.</p>"), 429);
        const f = await body(req), amount = num(f.custom) || num(f.pick), name = (f.name || "").trim().slice(0, 80);
        const err = amount < 100 ? "Pick an amount of at least \u20A6100." : !name ? "Please add your name." : f.method === "card" && c.paystack && !f.email?.trim() ? "Card payment needs your email address." : f.future && !f.phone?.trim() && !f.email?.trim() ? "Add a phone number or email so you can be reached, or untick the future updates box." : "";
        if (err) return send(page(c.title, `<p class="err">${esc(err)}</p><p><a href="javascript:history.back()">Go back and fix it</a></p>`), 400);
        const g = { id: crypto.randomBytes(4).toString("hex"), name, amount, phone: (f.phone || "").trim().slice(0, 30), email: (f.email || "").trim().slice(0, 100), note: (f.note || "").trim().slice(0, 300), anon: !!f.anon, future: !!f.future, ok: false, at: Date.now() };
        c.gifts.push(g); save();
        if (f.method === "card" && c.paystack) { const url = await payInit(c, a[1], g); if (url) return go(url); }
        const msg = `Hello, it is ${name}. I am sending ${naira(amount)} to "${c.title}".${g.note ? " " + g.note : ""}${g.future ? " You can contact me about future fundraising." : ""}`;
        return send(page(c.title, `<style>:root{--p:${accentOf(c)}}</style><h1>Thank you, ${esc(name.split(" ")[0])}</h1><p>${esc(c.thanks)}</p><div class="card"><h2>Send ${naira(amount)}</h2><p class="m">Transfer from your bank app using these details.</p>${bankCard(c)}</div>${c.whatsapp ? `<a class="btn g" href="https://wa.me/${c.whatsapp}?text=${encodeURIComponent(msg)}" rel="noopener">Tell the organiser on WhatsApp</a>` : ""}<p><a href="/c/${a[1]}">Back to the fundraiser</a></p>`, user));
      }
    }

    if (p.startsWith("/dashboard")) {
      if (!user) return go("/login");
      if (m === "GET" && p === "/dashboard") return send(page("My fundraisers", `<h1>My fundraisers</h1>${Object.entries(db.campaigns).filter(([, c]) => c.owner === user.email).map(([s, c]) => `<div class="card"><b>${esc(c.title)}</b><br><a href="/dashboard/${s}">Manage</a> &middot; <a href="/c/${s}">Public page</a></div>`).join("") || `<p class="m">Nothing here yet.</p>`}
<form class="card" method="post" action="/dashboard"><h2>Start a new one</h2><label>Title</label><input name="title" required placeholder="Help Ada find a place to call home"><label>Link name <small>(letters, numbers, dashes)</small></label><input name="slug" required pattern="[a-z0-9\\-]{3,40}" placeholder="ada-home"><button>Create</button></form>`, user));
      if (m === "POST" && p === "/dashboard") {
        const f = await body(req), slug = (f.slug || "").toLowerCase();
        if (user.verified === false) return send(page("Confirm your email", `<p class="err">Confirm your email first. Check your inbox for the link.</p>`, user), 403);
        if (!/^[a-z0-9-]{3,40}$/.test(slug) || db.campaigns[slug]) return send(page("Oops", `<p class="err">That link name is invalid or taken. Go back and try another.</p>`, user), 400);
        db.campaigns[slug] = { owner: user.email, title: (f.title || "My fundraiser").slice(0, 120), story: "", goal: 0, start: 0, thanks: "Thank you so much. It means more than I can say.", amounts: [5000, 10000, 20000, 50000], whatsapp: "", bank: "", number: "", account: user.name, gifts: [] };
        save(); return go("/dashboard/" + slug);
      }
      if (a = p.match(/^\/dashboard\/([a-z0-9-]+)(?:\/(export\.csv)|\/confirm\/([a-f0-9]+))?$/)) {
        const c = db.campaigns[a[1]]; if (!c || c.owner !== user.email) return send(page("Not found", "<h1>Not found</h1>", user), 404);
        if (m === "GET" && a[2]) {
          const q = s => `"${String(s ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
          res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${a[1]}-gifts.csv"` });
          return res.end("name,phone,email,amount,confirmed,ok_to_contact_again,date\n" + c.gifts.map(g => [q(g.name), q(g.phone), q(g.email), g.amount, g.ok, g.future, new Date(g.at).toISOString()].join(",")).join("\n"));
        }
        if (m === "GET") return send(dash(a[1], c, user));
        if (m === "POST" && a[3]) { const g = c.gifts.find(x => x.id === a[3]); if (g && !g.ok) { g.ok = true; save(); receipt(c, g); } return go("/dashboard/" + a[1]); }
        if (m === "POST") {
          const f = await body(req), amts = (f.amounts || "").split(",").map(num).filter(x => x > 0).slice(0, 6);
          let msg = ""; Object.assign(c, { title: (f.title || c.title).slice(0, 120), story: (f.story || "").slice(0, 3000), goal: num(f.goal), start: num(f.start), amounts: amts.length ? amts : c.amounts, whatsapp: digits(f.whatsapp).slice(0, 15), bank: (f.bank || "").slice(0, 60), number: (f.number || "").slice(0, 30), account: (f.account || "").slice(0, 80), accent: /^#[0-9a-f]{6}$/i.test(f.accent || "") ? f.accent : accentOf(c) });
          if (f.nopay) delete c.paystack; else if (f.paykey?.trim()) { if (process.env.APP_SECRET) c.paystack = enc(f.paykey.trim()); else msg = "Set APP_SECRET on the server first to enable card payments."; }
          save(); return send(dash(a[1], c, user, msg || "Saved."));
        }
      }
    }
    send(page("Not found", "<h1>Page not found</h1>", user), 404);
  } catch (e) { console.error(e); send(page("Error", "<h1>Something went wrong</h1>"), 500); }
}
export { handle, setDb, getDb, isDirty };
