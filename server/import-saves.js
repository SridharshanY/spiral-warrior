const fs = require("node:fs");
const path = require("node:path");
const {openStore,insertPlayer} = require("./postgres");

async function importSaves(store,dir) {
  if (!dir) throw Error("Pass a directory containing verified player snapshots");
  const read = name => JSON.parse(fs.readFileSync(path.join(dir,name),"utf8"));
  const ids = fs.readdirSync(dir).flatMap(file => {
    const match = /^player_([1-9][0-9]*)\.json$/.exec(file);
    return match ? [Number(match[1])] : [];
  });
  if (!ids.includes(10001)) throw Error("Missing primary player snapshot");
  const accounts = fs.existsSync(path.join(dir,"accounts.json")) ? read("accounts.json") : {};
  if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) throw Error("Invalid account index");
  const names = new Map(Object.entries(accounts));
  for (const alias of ["shogun","spiralplayer","player1"]) {
    if (names.has(alias) && names.get(alias)!==10001) throw Error("Conflicting primary alias");
    names.set(alias,10001);
  }
  const mapped = new Set(names.values());
  if (ids.length !== mapped.size || ids.some(id=>!mapped.has(id))) throw Error("Account index and player files differ");
  const schema = fs.readFileSync(path.join(__dirname,"../migrations/001_player_saves.sql"),"utf8");
  await store.transaction(async db => {
    // CREATE SCHEMA fails if this database has already been initialized.
    await db.query(schema);
    for (const id of ids) {
      const state = read("player_"+id+".json");
      if (state.id !== id || !Array.isArray(state.botParts)) throw Error("Invalid player snapshot "+id);
      await insertPlayer(db,state);
    }
    for (const [name,id] of names) {
      await db.query("INSERT INTO spiral_warrior.accounts VALUES ($1,$2)",[name,id]);
    }
  });
  return ids.length;
}
module.exports = {importSaves};
if (require.main === module) {
  if (!process.env.DATABASE_URL) throw Error("DATABASE_URL required");
  const store = openStore(process.env.DATABASE_URL);
  importSaves(store,process.argv[2])
    .then(count=>console.log("Imported players:",count))
    .catch(err=>{ console.error("Import failed",err.code || err.name); process.exitCode=1; })
    .finally(()=>store.close());
}
