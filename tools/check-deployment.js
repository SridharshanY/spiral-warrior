// Read-only release checks. No account is created or modified.
const assert = require("node:assert/strict");
const { X3ComDef } = require("../server/proto");
const { execFileSync } = require("node:child_process");

const origin = "https://spiral-warrior.onrender.com";
const revision = process.argv[2] || execFileSync("git", ["rev-parse", "HEAD"], {encoding:"utf8"}).trim();

async function get(path) {
  const response = await fetch(origin + path, {signal: AbortSignal.timeout(30000), cache: "no-store"});
  assert.equal(response.status, 200, path);
  return response;
}

async function check() {
  const status = await (await get("/health")).json();
  console.log("Live revision", status.revision || "unknown");
  assert.equal(status.ok, true);
  assert.equal(status.revision, revision);
  assert.equal(status.adventureResume, true);
  assert.equal(status.survivalCheckpoints, true);
  const notice = await (await get("/update/NoticeEng.txt")).text();
  assert.match(notice, /Survival Mode/);
  assert.doesNotMatch(notice, /127\.0\.0\.1/);
  const area = await (await get("/area/dataV2?area_id=6001&plt=1&ver=1.1.0.96")).text();
  const listing = X3ComDef.areaRet.decode(Buffer.from(area, "base64"));
  assert.equal(listing.code, 200);
  assert.equal(listing.areas.find(a => a.areaId === 6001)?.entry, origin + "/");
  const socket = new WebSocket(origin.replace("https:", "wss:"));
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("WebSocket timeout")), 20000);
    socket.onopen = () => { clearTimeout(timeout); resolve(); };
    socket.onerror = () => { clearTimeout(timeout); reject(new Error("WebSocket failed")); };
  }).finally(() => socket.close());
  console.log("Health, release flags, notice, area 6001 and WebSocket passed");
}

check().catch(error => { console.error(error.message); process.exitCode = 1; });
