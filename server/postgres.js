const { Pool } = require("pg");

function openStore(connectionString) {
  const pool = new Pool({connectionString, max: 4, connectionTimeoutMillis: 10000, statement_timeout: 10000});
  pool.on("error", err => console.error("[DB] Connection lost", err.code));
  async function transaction(work) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch (err) {
      await db.query("ROLLBACK").catch(() => {});
      throw err;
    } finally { db.release(); }
  }

  async function load(id) {
    const {rows} = await pool.query(
      "SELECT r.revision::text, r.state FROM spiral_warrior.save_revisions r WHERE r.player_id=$1 ORDER BY r.revision DESC LIMIT 1", [id]);
    if (!rows.length || rows[0].state.id !== id) throw Error("Missing player checkpoint");
    return rows[0];
  }

  async function register(name, makeState) {
    return transaction(async db => {
      // Serialize registration with imports and ID allocation across server instances.
      await db.query("LOCK TABLE spiral_warrior.players IN SHARE ROW EXCLUSIVE MODE");
      const {rows} = await db.query("SELECT player_id FROM spiral_warrior.accounts WHERE account_name=$1", [name]);
      if (rows.length) return rows[0].player_id;
      const id = (await db.query("SELECT max(player_id)+1 AS id FROM spiral_warrior.players")).rows[0].id;
      if (!id) throw Error("Player database has not been initialized");
      await insertPlayer(db, makeState(id));
      await db.query("INSERT INTO spiral_warrior.accounts VALUES ($1,$2)", [name,id]);
      return id;
    });
  }

  async function checkpoint(state, revision) {
    return transaction(async db => {
      // Compare with the latest revision even if the caller's revision has
      // already aged out. The primary key also protects simultaneous inserts.
      const {rows} = await db.query(`
        INSERT INTO spiral_warrior.save_revisions(player_id,revision,state)
        SELECT $1, $2::bigint + 1, $3::jsonb
        WHERE $2::bigint = (
          SELECT max(revision) FROM spiral_warrior.save_revisions WHERE player_id=$1
        )
        RETURNING revision::text`, [state.id,revision,state]);
      if (!rows.length) throw Object.assign(Error("Stale player revision"),{code:"STALE_SAVE"});
      // Cap storage per player.
      await db.query("DELETE FROM spiral_warrior.save_revisions WHERE player_id=$1 AND revision <= $2::bigint-20",
        [state.id,rows[0].revision]);
      return rows[0].revision;
    });
  }
  async function account(name, id) {
    const {rows} = await pool.query(name == null
      ? "SELECT * FROM spiral_warrior.accounts WHERE player_id=$1 ORDER BY account_name LIMIT 1"
      : "SELECT * FROM spiral_warrior.accounts WHERE account_name=$1", [name ?? id]);
    return rows[0];
  }
  return {load,register,account,checkpoint,transaction,close:()=>pool.end()};
}

async function insertPlayer(db, state) {
  await db.query("INSERT INTO spiral_warrior.players VALUES ($1)", [state.id]);
  await db.query("INSERT INTO spiral_warrior.save_revisions(player_id,revision,state) VALUES ($1,1,$2)", [state.id,state]);
}

module.exports = {openStore,insertPlayer};
