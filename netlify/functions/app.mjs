// Netlify Function: runs every page of Circlefund. Data lives in Netlify Blobs (free, built in).
import { getStore } from "@netlify/blobs";
import { Readable } from "node:stream";
import { handle, setDb, getDb, isDirty } from "../core.mjs";

export const config = { path: "/*" };

// Turn a web Request into the little req/res pair the app code expects, and collect its answer as a Response.
const run = (request, buf) => new Promise(resolve => {
  const u = new URL(request.url);
  const req = Object.assign(Readable.from(buf ? [buf] : []), {
    method: request.method, url: u.pathname + u.search, headers: Object.fromEntries(request.headers),
    socket: { remoteAddress: request.headers.get("x-nf-client-connection-ip") || "unknown" }
  });
  const res = {
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(body) { resolve(new Response(body ?? null, { status: this.status, headers: this.headers })); }
  };
  handle(req, res).catch(e => { console.error(e); resolve(new Response("Something went wrong", { status: 500 })); });
});

// Load the data, run the request, and save only if nothing else saved in between. If someone else did, load fresh and try again.
// Requests are handled one at a time inside an instance, because the app code keeps its data in one shared object.
let queue = Promise.resolve();
export const makeHandler = store => request => {
  const p = queue.then(() => work(store, request));
  queue = p.catch(() => {});
  return p;
};
const work = async (store, request) => {
  const buf = request.method === "GET" || request.method === "HEAD" ? null : Buffer.from(await request.arrayBuffer());
  for (let i = 0; i < 6; i++) {
    const cur = await store.getWithMetadata("db", { type: "json" });
    setDb(cur ? cur.data : { users: {}, campaigns: {}, sessions: {}, tokens: {} });
    const out = await run(request, buf);
    if (!isDirty()) return out;
    const r = await store.setJSON("db", getDb(), cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (r.modified) return out;
  }
  return new Response("Very busy right now. Please try again.", { status: 503 });
};

export default request => makeHandler(getStore({ name: "circlefund", consistency: "strong" }))(request);
