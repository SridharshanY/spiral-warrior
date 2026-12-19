const {test} = require("node:test");
const assert = require("node:assert/strict");
const {spawn} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {once} = require("node:events");

test("Concurrent players keep separate saves when the account index fails", {timeout:10000}, async t => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "sw-accounts-"));
  const index = path.join(dir, "accounts.json");
  const child = spawn(process.execPath, [require.resolve("../server/server.js")], {
    env: {...process.env,DATABASE_URL:"",REQUIRE_DATABASE:"0", PORT:"20016", SINGLE_PORT:"1", SAVES_DIR:dir, SAVE_FILE:"", RESET_SAVE:"0"},
    stdio:["ignore","pipe","inherit"]
  });
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) {
      const done = once(child,"exit");
      child.kill();
      await done;
    }
    for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir,name));
    fs.rmdirSync(dir);
  });
  for await (const line of require("node:readline").createInterface({input:child.stdout})) {
    if (line.includes("server listening")) break;
  }
  const login = name => fetch("http://127.0.0.1:20016/login?account=" + name);
  const [a,b] = await Promise.all(["Alice","Bob"].map(async name => (await login(name)).json()));
  assert.ok(a.id && b.id && a.id !== b.id);
  const read = id => JSON.parse(fs.readFileSync(path.join(dir, "player_" + id + ".json")));
  assert.equal(read(a.id).nickName,"Alice");
  assert.equal(read(b.id).nickName,"Bob");
  const snapshot = fs.readFileSync(index);
  fs.writeFileSync(index,"{");
  assert.equal((await login("Alice")).status,503);
  assert.equal(fs.readFileSync(index,"utf8"),"{");
  fs.writeFileSync(index,snapshot);
  assert.equal((await (await login("bob")).json()).id,b.id);
});
