# Spiral Warrior restoration workflow

Target the global Android client 1.1.0.96, version code 153. The release goal is a repeatable installation, a complete playable progression path, durable accounts and verified multiplayer for supported builds. This document tracks work through release. No release date or completion percentage has been established.

## Current position · 18 December 2026

| Area | Evidence | Remaining check |
| --- | --- | --- |
| Client | Previous builds passed archive checks for 11,899 entries and 4,215 CDN assets. The local APK reached Home. | Reproduce from a clean checkout with supplied inputs. Verify the mobile build independently. |
| Adventure | The first resume fix reached Render in 7bdc12b. The extended local test covers retries, HP updates, restarts and stale give-up requests. | The latest changes remain local. Verify a real battle on the emulator and a cloud reconnect. |
| Audio | 82 Japanese clips decoded with nonzero signal. | Hear character lines during combat and match each trigger to playback evidence. |
| Protocol | 67 ECS requests, 30 direct dispatch branches, 37 requiring review. GlobalAllTaskDetail currently sends an empty result. | Classify every request and operation. A branch count cannot measure gameplay completion. |
| Saves | Local JSON saves survive a process restart in the test. | Prove cloud storage survives replacement of the server instance and restore a backup. |

## Next work session

Forestia Normal was cleared locally on 18 December 2026. Start the latest server on a separate copy of the saved pre-boss checkpoint to verify the new item drop handling. Check the repair station on a fresh node because older saves do not record which top received an upgrade. Confirm Siderium opens after a server restart. Use the cases below for regression testing.

1. Run the checks below and capture the revision. Keep local APK commits separate from server releases. The local main branch and origin/main have diverged. Preserve uncommitted work.
2. Run the updated server with a disposable save. Confirm the emulator uses that server. Record the chapter, difficulty, seed, version, current node, HP, keys, rewards and completed nodes before battle.
3. Win a normal encounter, choose a reward, return to the map, finish a second encounter, then reconnect and restart the server. Compare each checkpoint. A normal win must preserve the map and charge no extra entry key. Only the selected reward should persist once.
4. Repeat with a loss, revive, explicit abandonment, expired map and final boss. Capture the reason for each exit. Check whether the client sent GiveUpMap, a new EnterMap or a stale version. Preserve intentional exits.
5. If any checkpoint fails, save a minimal redacted fixture, reproduce with a failing test, fix and rerun. If all pass, record local evidence and prepare the server patch for staging.

## Milestones and exit tests

Each row is a goal. Work in dependency order. Audio and build verification can proceed while progression work is underway.

| Goal | Depends on | Current state | Evidence required to close |
| --- | --- | --- | --- |
| G0 · Reproducible baseline | — | Partial | Inventory supplied assets, client configuration and build tools. Document build inputs outside Git, preserve signing continuity, isolate saves and reproduce both APK variants. Confirm package, endpoint, signature and launch. |
| G1 · Progress and recovery | G0 baseline checks | Active | Pass the next-session cases above on fresh and existing saves. Test interrupted writes, save migration, two distinct accounts, simultaneous sessions, cloud restart, redeploy and backup restore. No cross-account changes or silent resets. |
| G2 · Story and core battles | G1 | Partial | Inventory chapters and stage prerequisites from tables. Complete tutorial, Adventure, story dialogue, diary, PvE and quick match. Check every unlock, win, loss, replay, first-clear reward and next-stage transition. Include final stages. |
| G3 · Inventory and economy | G1 | Partial | With unlimited currency disabled, verify parts, lineups, equipment, upgrades, skins, shop tabs, merchant refresh, lottery pity, keys and energy. Check exact balances, insufficient funds, duplicate requests, caps and daily rollover. |
| G4 · Missions and events | G2, G3 | Partial | Verify achievements, daily and global tasks, chests, mail, exchanges, event schedules and claims. Test late login and time boundaries. Every reward can be claimed exactly as often as intended. |
| G5 · Remaining combat modes | G2, G3 | Pending | Exercise championship, defense, survival, tower, secret areas and every remaining visible mode. Check opponent selection, round progression, surrender, disconnect, results, rankings, season resets and payouts. |
| G6 · Multiplayer and community | G1, G3 | Pending | Use independent accounts to test matchmaking, synchronized outcomes, reconnects, friends, chat, clubs, roles, contributions, wishes and club competition. Verify permission boundaries, moderation and persistence. |
| G7 · Audio and client stability | G0 baseline checks | Partial | Map all voice clips to triggers, test combat with effects enabled and muted, and verify volume, music, interruptions and resume. Resolve the malformed CometService endpoint. Check cold start, loading, network loss and background recovery for crashes and retry loops. |
| G8 · Coverage and parity review | G2–G7 | Pending | Reconcile all request types, operation variants, menus and content tables with evidence. Replace empty success responses. Classify unused, developer-only and retired integrations separately. Record any visible differences and obtain agreement on substitutions. |
| G9 · Release and preservation | G0–G8 | Pending | Pass the release checklist below, tag the verified revision, archive permitted inputs and checksums, and perform a clean restore using the runbook. |

## Local recovery checks

Run the tests with ports 20014–20016 free. The Adventure test starts with a disposable save and the account test uses a temporary directory. Keep the entire save directory together when backing it up, including accounts.json. Stop writes before copying it. A backup on the same disk cannot protect against a cloud instance losing its filesystem.

The server reads the committed save first, then a complete pending write, then the previous save and any pending backup. If recovery succeeds, the invalid primary is retained under an .invalid- timestamp suffix. Recovery from the previous save can lose the most recent transaction. If all candidates fail, preserve the directory and restore a known good copy to a separate staging location before restarting. Keep RESET_SAVE disabled during recovery.

## Repeatable checks

Use Node 24 for the test runner and built-in WebSocket client. Run from the repository root. On Windows use npm.cmd if PowerShell blocks npm.ps1.

```powershell
git status -sb
git rev-parse HEAD
npm.cmd run check
npm.cmd run restoration:audit
npm.cmd test
```

The audit scans literal protoId comparisons in server/server.js against server/proto.js. Review alternate dispatch paths manually. For each request, list operation values and map them to a screen, state change, response and test. Recheck the scanner after router changes. The Adventure test starts its own server on ports 20014 and 20015 and uses a temporary save. Keep those ports free. Put new automated tests under test/ with a .test.js suffix.

For manual testing, use emulator-5554 and a dedicated SAVE_FILE. Use a fresh save and a copy of an existing save. Test normal progression with UNLIMITED_CURRENCY=0 and ENABLE_GUIDE=1 on the fresh account. Keep developer shortcuts in a separate run. Never use production saves for destructive test cases.

### Evidence record

Copy this row for each case into the release log. Keep access tokens, device identifiers, private keys and player data out of logs and commits.

| Goal / case | Revision and build | Setup and steps | Expected and actual state | Evidence | Result / remaining issue |
| --- | --- | --- | --- | --- | --- |
| G1 / resume | Local working tree, Node 24 | Run test/adventure.test.js with isolated save | Map, HP and choices survive restart. Stale abandon rejected. | Automated test, 18 Dec 2026 | Passed locally. Device verification open. |
| G1 / interrupted writes | Local working tree, Node 24 | Truncate primary, recover backup, try pending write and wrong account | Valid data restored. All-invalid case refuses overwrite. | test/adventure.test.js | Passed locally |
| G1 / account separation | Local working tree, Node 24 | Concurrent HTTP logins, then damage index | Separate IDs and saves. Invalid index preserved and login returns 503. | test/accounts.test.js | Passed locally. Full simultaneous gameplay open. |
| G1 / Forestia | Voice APK on emulator-5554 | Win battle at 20001, return to map and relaunch after crash | Same seed 147445423 and earlier nodes, HP 5842 to 2984 | Local save and UI, 18 Dec 2026 | Resumed at completed node 20001 with 2984 HP. Emulator translation layer abort in mmap_posix.cc remains open. |
| G7 / combat audio | Voice APK on emulator-5554 | Forestia skill activation | Playback log 001Aiko_01_jp with audio ID 90 | Android logcat | Trigger verified. Audibility open. |
| G1 / second battle | Forestia Normal, local QA server | Repair, win elite fight at 50005, restart server and app | Same seven nodes and seed, HP 4839, gold 100002699, same key count and entry count | Compared checkpoint against restored save and map UI | Passed after restart. Post-battle crash reproduced twice in the emulator ARM translator during executable memory allocation. |
| G1 / module recovery | Local server and voice APK | Reload completed choice 200143 | Heavy Armor 4223 restored once, visible in Modules | Emulator UI and test/adventure.test.js | Passed. Pending choices grant nothing. |
| G1 / wallet | Node 24 | Run Adventure test with UNLIMITED_CURRENCY=0 and with default settings | Save currency entries and player sync match gold and diamonds immediately after reward | test/adventure.test.js | Passed locally. |
| G7 / elite audio | Forestia elite fight | Activate combat skills | 006Naissus_02_jp and 003Ana_02_jp produced audio IDs | Android logcat | Playback requests verified. Audibility open. |
| G1 / Forestia Normal clear | Local voice APK, existing server | Resume after translation abort at boss node 80003, defeat Venus and finish dialogue | Adventure Clear, 11/14 locations, three wins, LevelProcess[1] = 1, map version zero. Siderium unlocked. | scratch/forestia-clear.png and scratch/forestia-unlocked.png | Passed locally. Forestia shows 24% exploration progress. |
| G7 / crash retry | Android 37 x86_64 emulator | First attempt aborted in Berberis. Retry at 720x1600 and 280 dpi with third top | Reached chapter list without another abort. Restored original display settings. | Emulator log and screenshots | Cause unresolved. Repeat with one variable changed at a time. |
| G1 / selected top and boss drops | Updated server in automated tests | Apply repair bonus to second top, restart, replay request, resume boss and claim recorded drops | Bonus stays on second top. Duplicate results leave save unchanged. Five pieces for item 2007 granted once. | test/adventure.test.js | Passed locally. Live boss session used earlier server code. |
| G1 / Prologue Normal clear (device) | Render `793aa6d`, cloud APK on `71e8bc7b` | Clear stale run, enter First Class Normal, win 2 battles, apply Power Strengthen (+10% atk), defeat boss | Map, HP (3403/4530), top power (6946→7640), and Adventure Clear (6/8, 3 wins) persisted; Chapter 1 Forestia unlocked | Phone screenshots, 18 Dec 2026 | Passed on physical device against Render. |
| G7 / combat audio (device) | Cloud APK on `71e8bc7b` | Trigger top ultimate in First Class Normal battle | `JS: [Voice] 001Aiko_01_jp 53` logged in `logcat` | Android `logcat`, 18 Dec 2026 | Trigger verified on device. Audibility still needs user confirmation. |
| G5 / Super Championship | Render `193b101`, cloud APK on `71e8bc7b` | Set `RaceScore: 1`, `JoinIndex: 1`, `Vouchers: 10` on `CHAMPION_RACE`, challenge `Zealous Top User`, win `2:0`, tap Back | Ranking list loaded (`x10` tickets), match played and won `2:0`, returned cleanly to ranking | Phone screenshots, 18 Dec 2026 | Super Championship battle loop verified on device. |
| G5 / Survival Mode | Render `193b101`, cloud APK on `71e8bc7b` | Open Challenge -> Survival Mode -> Novice Arena -> tap 200 Gold | Screen and Novice Arena reward/entry popup load; tapping 200 Gold shows `LOADING` for ~2s then nothing (`lastUnhandledProto: null`, no JS errors) | Phone screenshots & `logcat`, 18 Dec 2026 | Entry/matchmaking handler needs inspection (likely `X3MatchService` or `ECS_BoutOpr` response). |

Mark a goal verified only after every applicable exit test passes on its target environment. Reopen it on regression. Prioritize lost saves, crashes and blocked progression before balance and presentation issues.

## Release checklist

- [ ] Record every player-facing feature as verified, missing, partial or an explicitly accepted substitute. No unexplained gaps, blocked progression, reproducible crashes, duplicate payouts or data loss remain.
- [ ] Run a fresh account from tutorial through endgame and repeat representative paths on an upgraded save. Verify the local and cloud builds on the emulator and an authorized physical device.
- [ ] Test two accounts concurrently and during network interruption. Verify cloud save durability, rollback and restore on a staging copy.
- [ ] Review legacy ads, purchases, analytics and external services. Keep unavailable services clearly labeled. Never represent a simulation as a live transaction. Document unavailable features in the release notes.
- [ ] Run clean installation and in-place upgrade tests. Record APK hashes, server revision, data version, build commands, test results and known limitations. Keep signing keys and private saves outside the archive.
- [ ] Verify a staged release, deploy with authorization, check the running version, then repeat login, battle, save and reconnect tests. Roll back if a critical check fails.

**Full restoration** requires evidence for the entire agreed playable scope. If essential original behavior remains unavailable, label the build a partial restoration and list the gaps explicitly.
