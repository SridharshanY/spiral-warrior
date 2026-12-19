# PostgreSQL player saves

Render revision `e5661d1` uses Neon PostgreSQL. The repository's bundled save is an old Prologue fixture. The emulator checkpoints belong to QA. Neither is a verified mobile backup.

On 19 Dec 2026 the owner chose a fresh start. Neon production database `neondb` was initialized with the server defaults for player 10001, revision 1, three login aliases, 10 parts per slot and no cleared chapters. Do not run the import on this initialized branch. The import instructions below apply to empty databases only. QA player 10002 verified a separate live save after deployment.

## Before switching

1. Preserve the current account index and player files before restarting Render or editing its environment. Check any available backup or export. If no verified snapshot exists, decide what progress to reconstruct before creating the first production checkpoint.
2. Keep a separate untouched copy. Prepare a directory outside Git with `player_10001.json`, one `player_<id>.json` per additional player and `accounts.json` mapping normalized account names to numeric IDs. The three original aliases shogun, spiralplayer and player1 map to 10001. Check the inventory, unlocked chapters and active map against the intended account.
3. Rehearse with an empty staging database first. Keep the database URL in a secret store. Use a TLS connection with certificate verification. Never put credentials in the APK or logs.

## Import and verification

Run `npm ci` and set `DATABASE_URL` in the import process environment. Run `npm run saves:import -- <verified-directory>` once against the target database. Schema creation and all rows commit together. An existing spiral_warrior schema stops the import. Never drop a live schema to retry.

Set `DATABASE_URL` for the runtime and leave `RESET_SAVE` and `SAVE_FILE` unset. Render requires the URL. For other hosts, set `REQUIRE_DATABASE=1` to disable file fallback. Keep one server instance during verification. The existing login protocol trusts client-supplied identity and needs authentication work before wider access.

Verify `/health` reports `storage` as `postgres`. Compare the player ID, parts, currencies and chapter progress. Win a battle on a QA account, record the seed, location, HP and rewards, restart the server and reconnect. Verify the same map and inventory. Stop writes if verification fails. Preserve the database and use a database-compatible server for rollback.

The server retains the latest 20 save revisions per player. These can span only a few battles. Keep independent database backups. To recover an older state, verify the player ID and checkpoint first and append it as a new revision against the latest revision. Never overwrite the history.

## Tests

Run `npm test` with Node 22.4 or newer. The PostgreSQL test requires `TEST_POSTGRES_URL` pointing to a disposable local PostgreSQL instance at 127.0.0.1 with permission to create databases. It creates and drops its own uniquely named test database. The file-based tests clear the inherited database connection.

## Free play

Login also raises every active Bey part to its table cap (level 15), each emitter to its own 3–5 star limit, and grants one level 30, six-star core of each of the 17 types. Active Adventure part snapshots receive the same levels without changing HP or map position. Player level and chapter progression remain earned. Set `MAX_EQUIPMENT=0` to stop future automatic upgrades while keeping catalog grants. Existing upgrades remain saved.

Game login grants active catalog parts, skins, emitters, cosmetics and supplies by default. Existing upgrades, selected equipment and balances above the refill amounts are retained. Deleted items, internal placeholders, paid pass status, earned progression counters and chapter clears are excluded. Set `GRANT_ALL_ITEMS=0` to stop future grants. This does not remove items already saved.

The default currency floors are 99,999,999 gold, 9,999,999 diamonds, 999,999 for other catalog currencies, 999 for energy and keys, and 9,999 for draw and challenge tickets. Set `UNLIMITED_CURRENCY=0` to stop currency refills. Disable both settings to test normal spending from an existing save.

Player revisions include the inventory, wallet, profile, selected equipment, daily login counters, task progress, earned item totals, claimed rewards, race history and Adventure state. Earned totals begin with this release. Free login grants do not add to them. The server uses the level table's task count for advancement and adds the listed rewards once on promotion. Client-only features and modes without server handlers still require restoration.
