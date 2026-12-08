import { makeHandler } from "./netlify/functions/app.mjs";
// in-memory stand-in for Netlify Blobs, with etag checks and delays so requests really interleave
const mem = {}; let ver = 0, rivals = 0;
const wait = () => new Promise(r => setTimeout(r, Math.random() * 8));
const store = {
  async getWithMetadata(k) { await wait(); return mem[k] ? { data: JSON.parse(mem[k].v), etag: mem[k].e } : null; },
  async setJSON(k, v, o) { await wait();
    // pretend another server instance saved a gift just before us, about 40% of the time
    if (mem[k] && Math.random() < 0.4) { const d = JSON.parse(mem[k].v); const c = d.campaigns["ada-home"]; if (c) { c.gifts.push({ id: "r" + (++rivals), name: "Rival", amount: 1, ok: false, at: 0 }); mem[k] = { v: JSON.stringify(d), e: String(++ver) }; } }
    const cur = mem[k];
    if (o.onlyIfNew && cur) return { modified: false };
    if (o.onlyIfMatch && (!cur || cur.e !== o.onlyIfMatch)) return { modified: false };
    mem[k] = { v: JSON.stringify(v), e: String(++ver) }; return { modified: true, etag: mem[k].e }; }
};
const h = makeHandler(store);
const post = (path, form, cookie) => h(new Request("http://x" + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(form).toString() }));
const get = (path, cookie) => h(new Request("http://x" + path, { headers: cookie ? { cookie } : {} }));
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };

let r = await post("/signup", { name: "Ada", email: "a@b.co", password: "password1" });
ok(r.status === 303, "signup redirects");
const cookie = r.headers.get("set-cookie").split(";")[0];
r = await post("/dashboard", { title: "Help Ada", slug: "ada-home" }, cookie); ok(r.status === 303, "create fundraiser");
r = await post("/dashboard/ada-home", { title: "Help Ada", story: "hi", goal: "100000", start: "0", amounts: "5000,10000", whatsapp: "2348030000000", bank: "GTB", number: "0123456789", account: "Ada" }, cookie);
ok(r.status === 200 && (await r.text()).includes("Saved"), "edit fundraiser");
r = await get("/dashboard/ada-home", null); ok(r.status === 303, "dashboard needs login");
// 10 friends give at the same moment
const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => post("/c/ada-home/give", { pick: "5000", name: "Friend" + i })));
ok(rs.every(x => x.status === 200), "10 simultaneous gifts accepted");
const saved = JSON.parse(mem.db.v);
const gs = saved.campaigns["ada-home"].gifts, mine = gs.filter(g => g.name.startsWith("Friend"));
ok(mine.length === 10 && new Set(mine.map(g => g.name)).size === 10, "all 10 gifts saved exactly once, despite " + rivals + " rival writes (got " + mine.length + ")");
ok(gs.length === 10 + rivals, "rival gifts kept too, nothing overwritten");
const id = saved.campaigns["ada-home"].gifts[0].id;
r = await post("/dashboard/ada-home/confirm/" + id, {}, cookie); ok(r.status === 303, "confirm gift");
r = await get("/c/ada-home"); ok((await r.text()).includes("5,000 raised"), "progress shows confirmed gift");
r = await get("/dashboard/ada-home/export.csv", cookie); ok((await r.text()).includes("Friend"), "CSV export");
r = await get("/nope"); ok(r.status === 404, "404 page");
