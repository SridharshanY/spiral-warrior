# PostgreSQL player saves

## RC5 compatibility - 21 December 2026

The 2.3.0 candidates use the existing Neon schema. No database migration or save reset is needed. Public Adventure scaling is calculated on the device. Current HP can reflect temporary levels. Preserve the run, node choices and HP during restores. A reconnect timeout by itself does not justify a database rollback.

## Live accounts - 20 December 2026

Render uses Neon. The 2.1.0 public client generates a local key and sends it over HTTPS at login. Its digest binds an account on first use. Do not log headers, share the private owner APK, clear application data or assume a nickname can restore access. See [public transfer instructions](README.md#move-a-public-save). Render f91213b stores a digest of the active recovery code. Redemption changes the device binding, removes the digest and advances the login version. Preserve the latest deviceHash and loginVersion and discard recoveryHash during manual rollback. Restoring stale authentication fields can reauthorize a revoked phone.

Only player ID 10001 receives the owner inventory and refills. The private key must match the deployed digest. The one-time reset appended starter revisions for IDs 10002 through 10009. It kept the account index and excluded Shogun. Do not rerun the reset on deployment. Existing revision history rotates after 20 saves per player.

Check the latest revision per player using numeric descending revision order. For recovery, stop concurrent writes and preserve the current key binding. Validate the player ID and restore a reviewed backup as a new revision. Never import the bundled starter fixture over live saves.

## Historical first migration

## Before switching

1. Preserve the current account index and player files before restarting Render or editing its environment. Check any available backup or export. If no verified snapshot exists, decide what progress to reconstruct before creating the first production checkpoint.
2. Keep a separate untouched copy. Prepare a directory outside Git with `player_10001.json`, one `player_<id>.json` per additional player and `accounts.json` mapping normalized account names to numeric IDs. The three original aliases shogun, spiralplayer and player1 map to 10001. Check the inventory, unlocked chapters and active map against the intended account.
3. Rehearse with an empty staging database first. Keep the database URL in a secret store. Use a TLS connection with certificate verification. Never put credentials in the APK or logs.

## Import and verification

Run `npm ci` and set `DATABASE_URL` in the import process environment. Run `npm run saves:import -- <verified-directory>` once against the target database. Schema creation and all rows commit together. An existing spiral_warrior schema stops the import. Never drop a live schema to retry.

Set DATABASE_URL for the runtime and leave RESET_SAVE and SAVE_FILE unset. Render requires the URL. Other hosts should set REQUIRE_DATABASE=1. Keep a single instance because the session signing key is process-local. Sign in again after a server restart. Never set LOCAL_TEST_LOGIN in deployment.

Verify `/health` reports `storage` as `postgres`. Compare the player ID, parts, currencies and chapter progress. Win a battle on a QA account, record the seed, location, HP and rewards, restart the server and reconnect. Verify the same map and inventory. Stop writes if verification fails. Preserve the database and use a database-compatible server for rollback.

The server retains the latest 20 save revisions per player. These can span only a few battles. Keep independent database backups. To recover an older state, verify the player ID and checkpoint first and append it as a new revision against the latest revision. Never overwrite the history.

## Tests

Run `npm test` with Node 22.4 or newer. The PostgreSQL test requires `TEST_POSTGRES_URL` pointing to a disposable local PostgreSQL instance at 127.0.0.1 with permission to create databases. It creates and drops its own uniquely named test database. The file-based tests clear the inherited database connection.

## Free play

The following flags apply only to Shogun. Public players earn their inventory even with all three flags enabled.

Login also raises every active Bey part to its table cap (level 15), each emitter to its own 3–5 star limit, and grants one level 30, six-star core of each of the 17 types. Active Adventure part snapshots receive the same levels without changing HP or map position. Player level and chapter progression remain earned. Set `MAX_EQUIPMENT=0` to stop future automatic upgrades while keeping catalog grants. Existing upgrades remain saved.

Game login grants active catalog parts, skins, emitters, cosmetics and supplies by default. Existing upgrades, selected equipment and balances above the refill amounts are retained. Deleted items, internal placeholders, paid pass status, earned progression counters and chapter clears are excluded. Set `GRANT_ALL_ITEMS=0` to stop future grants. This does not remove items already saved.

The default currency floors are 99,999,999 gold, 9,999,999 diamonds, 999,999 for other catalog currencies, 999 for energy and keys, and 9,999 for draw and challenge tickets. Set `UNLIMITED_CURRENCY=0` to stop currency refills. Disable both settings to test normal spending from an existing save.

Player revisions include the inventory, wallet, profile, selected equipment, daily login counters, task progress, earned item totals, claimed rewards, race history and Adventure state. Earned totals begin with this release. Free login grants do not add to them. The server uses the level table's task count for advancement and adds the listed rewards once on promotion. Client-only features and modes without server handlers still require restoration.
