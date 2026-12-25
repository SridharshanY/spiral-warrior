# Spiral Warrior restoration workflow

Follow the [running work log](WORKLOG.md) for session updates, version targets and verification status.

Target the global Android client 1.1.0.96, version code 153. The release goal is a repeatable installation, a complete playable progression path, durable accounts and verified multiplayer for supported builds. This document tracks work through release. No release date or completion percentage has been established.

## Current position - 25 December 2026

Public RC9 (184) runs on SpiralQA371 user 10. Private RC5 (177) was installed over owner 2.2.0 on the phone and reached the login screen. Render runs e5dd443 with Neon. No migration is required.

| Check | Evidence |
| --- | --- |
| Account access | RC9 supports optional password linking on five installations including the original. Recovery codes revoke links and clear passwords. Verify a second physical device before promotion. Email reset is unavailable. |
| Public login and upgrades | Native name entry in RC8. Server repairs legacy parts on login. Verified Thunderclap level 3 to 4 through the item protocol. |
| Starter and Chapter 1 | Training, first upgrade, Championship reward, Forestia elite and boss cleared across QA builds |
| Chapter 2 | RC6 resumed Atlas after an RC5 emulator crash. Siderium Normal cleared with five wins. Cold restart retained the clear and rewards. |
| Chapter 3 | Public RC7 at GP 25, all resource options off. Defeated two elites and Hanzo. Neon recorded Normal 3 and four keys remaining. |
| Reconnect | The old 873/18 stall led to a timeout fix. The UI now prompts after 18 seconds. Retry worked after networking returned. |
| Public resources | Settings > Gameplay controls currency, energy and owned part fragments independently. Keep all off for normal progression checks. |
| RC8 economy | Shop checkout, wrapped gifts and starter lottery covered by 24 passing tests. RC7 remains the client. Public QA verified all three free gifts and sold-out markers after reopening. Paid currency purchases and lottery still need UI checks. |
| RC8 achievements | 80 active definitions including statistics. Public RC7 verified My Story and Forestia claims, 15 total points and saved payouts. All 28 tests passed. Historical activity without counters is incomplete. |
| RC8 merchant | Level-based stock, refresh payments and client cache replacement covered by 31 passing tests. Fixed stock cannot be rerolled. |
| Next session | Continue equipment and remaining achievement conditions. Story paused at GP 25. Investigate Android 17 translation crashes and verify the post-boss dialogue and result screen on a second run. Check timed chests and repeat long sessions. |

The Android 17 emulator can still abort in the ARM translation library. Owner RC5 gameplay on the phone remains unverified. Chapters 4 through 10 and higher difficulties have formula tests only.

## Earlier milestones - 20 December 2026

### Championship testing

On public RC2, enter Super Championship, tap Battle, and spend a ticket to challenge a listed player. Win two rounds with different tops. Check the payout on the result screen, then return Home to open the chest. The public QA save reached level 3 and retained the Adventure tutorial completion flag.

The daily competition gold counter excludes the wallet balance and level bonuses. It resets at UTC midnight. Bronze I paid 50 gold for a win. The first chest gave 50 more and four part entries. The resulting level-up added 20,000 gold. Test duplicate claims and entry retries with the PostgreSQL suite.

Public 2.2.0 RC3 keeps the first two robot divisions on the client and uses the server standings protocol from division three. Opponents are simulated. Results settle when the Championship screen opens after reaching the direct win target or after midnight UTC+8. The game data sets the win target and ranking thresholds for each division. The first training chest opens immediately. Later chests require a countdown or an explicit speed-up. Only one countdown runs at a time.

The first run hit a missing chest before the fix. Repeat on a fresh public profile to verify uninterrupted training. Global player rankings, long-season rewards and paid chest queues are still pending.

Render df79c03 uses the part upgrade tables. On SpiralQA371, QA 10002 restored a save, reached level two, upgraded Behemoth, installed public RC2 over RC1, created a recovery code and resumed at Championship registration. Use the [walkthrough](README.md#move-a-public-save).

### 2.1 baseline

Android 2.1.0 uses the 1.1.0.96 protocol. Render deployed 366fd04 with Neon saves. The [public walkthrough](README.md#first-game) and [save policy](SAVE_MIGRATION.md) supersede the historical instructions below. Use the emulator for public builds and preserve the private phone installation.

- Verified private code 159 updated RC4 in place. Shogun reached Home, retained level 5 and had all 37 upper parts at level 15.
- Verified eight other saves reset at level 1 and Shogun stayed at revision 247 during the reset. No account mappings were deleted.
- Public code 158 passed signing and alignment checks. Six automated tests passed with PostgreSQL, including training, level two, repeat rewards, login isolation and restart.
- Survival displayed 27/81 on the physical phone after advancing. The earlier QA protocol run confirmed 9 and 3. Audio remains subject to listening checks during extended battles.

## Historical deployment record



| Component | Status | Evidence |
| --- | --- | --- |
| Server | Live on Render | [204c621](https://github.com/SridharshanY/spiral-warrior/commit/204c621b4d5f5ed7820906fcc8393f083525b53a) includes the Survival changes in 0805104. The [health endpoint](https://spiral-warrior.onrender.com/health) reported the full revision and enabled Adventure resume and Survival checkpoints. |
| GitHub | Published | The annotated tag [mobile-v2.0.0-rc1](https://github.com/SridharshanY/spiral-warrior/tree/mobile-v2.0.0-rc1) identifies the mobile build record at bf98d1a. The server revision is separate. APKs and signing keys remain outside Git. |
| Routing | Passed on Render | The announcement no longer advertises localhost. Area 6001 returned the HTTPS Render address. A secure WebSocket opened successfully. |
| Survival | Cloud protocol check passed | One new QA account logged in, entered a three-player match and reported equipment. After disconnect and reconnect, the race bytes matched. An intermediate loss and elimination produced one recorded loss and a cleared checkpoint on fresh login. This did not exercise a server replacement or physical phone. |
| Client | Emulator verified | V2 upgraded in place from 153 to 154. The release archive, CDN assets, native alignment, reconnect check and all three server tests passed. A physical phone update remains outside this deployment. |

Recheck this deployment from the repository root with Node 24. The command uses read-only requests and a WebSocket handshake. Pass the server SHA explicitly when documentation advances main.

```powershell
node tools/check-deployment.js 204c621b4d5f5ed7820906fcc8393f083525b53a
```

| Area | Evidence | Remaining check |
| --- | --- | --- |
| Client | Previous builds passed archive checks for 11,899 entries and 4,215 CDN assets. The local APK reached Home. | Reproduce from a clean checkout with supplied inputs. Verify the mobile build independently. |
| Adventure | Render includes the resume fix. The extended local test covers retries, HP updates, restarts and stale give-up requests. | Verify an Adventure battle and reconnect on the deployed service with an isolated account. |
| Audio | 82 Japanese clips decoded with nonzero signal. | Hear character lines during combat and match each trigger to playback evidence. |
| Protocol | 67 ECS requests, 33 direct dispatch branches, 34 requiring review. GlobalAllTaskDetail currently sends an empty result. | Classify every request and operation. A branch count cannot measure gameplay completion. |
| Saves | Local JSON saves survive a process restart in the test. | Prove cloud storage survives replacement of the server instance and restore a backup. |

## Next work session

1. Continue public QA on the SpiralQA371 emulator. Check the introduction, tutorial launch, reward display, upgrade, rename, second battle and return after restart. Preserve the owner's private installation.
2. Compare level, wallet, equipment, quest progress and chapter rewards across a reconnect. Verify an upgraded part survives and duplicate rewards do not issue twice.
3. Test recovery on physical public devices before wider release. Add server validation for reported results and economy operations. Survival opponents are still simulated.
4. Verify collision sounds during several full battles and after backgrounding. Record the device and Android version.

## Milestones and exit tests

Each row is a goal. Work in dependency order. Audio and build verification can proceed while progression work is underway.

| Goal | Depends on | Current state | Evidence required to close |
| --- | --- | --- | --- |
| G0 · Reproducible baseline | — | Partial | Inventory supplied assets, client configuration and build tools. Document build inputs outside Git, preserve signing continuity, isolate saves and reproduce both APK variants. Confirm package, endpoint, signature and launch. |
| G1 · Progress and recovery | G0 baseline checks | Active | Pass the next-session cases above on fresh and existing saves. Test interrupted writes, save migration, two distinct accounts, simultaneous sessions, cloud restart, redeploy and backup restore. No cross-account changes or silent resets. |
| G2 · Story and core battles | G1 | Partial | Inventory chapters and stage prerequisites from tables. Complete tutorial, Adventure, story dialogue, diary, PvE and quick match. Check every unlock, win, loss, replay, first-clear reward and next-stage transition. Include final stages. |
| G3 · Inventory and economy | G1 | Partial | With unlimited currency disabled, verify parts, lineups, equipment, upgrades, skins, shop tabs, merchant refresh, lottery pity, keys and energy. Check exact balances, insufficient funds, duplicate requests, caps and daily rollover. |
| G4 · Missions and events | G2, G3 | Partial | Verify achievements, daily and global tasks, chests, mail, exchanges, event schedules and claims. Test late login and time boundaries. Every reward can be claimed exactly as often as intended. |
| G5 · Remaining combat modes | G2, G3 | Partial | Exercise championship, defense, survival, tower, secret areas and every remaining visible mode. Check opponent selection, round progression, surrender, disconnect, results, rankings, season resets and payouts. |
| G6 · Multiplayer and community | G1, G3 | Pending | Use independent accounts to test matchmaking, synchronized outcomes, reconnects, friends, chat, clubs, roles, contributions, wishes and club competition. Verify permission boundaries, moderation and persistence. |
| G7 · Audio and client stability | G0 baseline checks | Partial | Map all voice clips to triggers, test combat with effects enabled and muted, and verify volume, music, interruptions and resume. Resolve the malformed CometService endpoint. Check cold start, loading, network loss and background recovery for crashes and retry loops. |
| G8 · Coverage and parity review | G2–G7 | Pending | Reconcile all request types, operation variants, menus and content tables with evidence. Replace empty success responses. Classify unused, developer-only and retired integrations separately. Record any visible differences and obtain agreement on substitutions. |
| G9 · Release and preservation | G0–G8 | Partial | Server deployed and mobile RC tagged. Pass the remaining release checks below, archive permitted inputs and checksums, and perform a clean restore using the runbook. |

## Local recovery checks

Run the tests with ports 20014–20017 free. The Adventure test starts with a disposable save and the account test uses a temporary directory. Keep the entire save directory together when backing it up, including accounts.json. Stop writes before copying it. A backup on the same disk cannot protect against a cloud instance losing its filesystem.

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

To exercise both Survival search timers at normal speed, run the following separately after the suite. Allow about two minutes. The test uses the same port as the fast Survival check.

```powershell
$env:TEST_SURVIVAL_TIMERS = '1'
try { node --test test/survival.test.js } finally { Remove-Item Env:TEST_SURVIVAL_TIMERS }
```

The audit scans literal protoId comparisons in server/server.js against server/proto.js. Review alternate dispatch paths manually. For each request, list operation values and map them to a screen, state change, response and test. Recheck the scanner after router changes. The Adventure test starts its own server on ports 20014 and 20015 and uses a temporary save. Keep those ports free. Put new automated tests under test/ with a .test.js suffix.

For public Android checks, target the SpiralQA371 emulator by serial. Use separate disposable accounts and staging data for destructive tests. Keep the owner build on Shogun's phone. Older device references below are historical evidence.

### Evidence record

Copy this row for each case into the release log. Keep access tokens, device identifiers, private keys and player data out of logs and commits.

| Goal / case | Revision and build | Setup and steps | Expected and actual state | Evidence | Result / remaining issue |
| --- | --- | --- | --- | --- | --- |
| G1 / resume | Local working tree, Node 24 | Run test/adventure.test.js with isolated save | Map, HP and choices survive restart. Stale abandon rejected. | Automated test, 18 Dec 2026 | Passed locally. Device verification open. |
| G1 / interrupted writes | Local working tree, Node 24 | Truncate primary, recover backup, try pending write and wrong account | Valid data restored. All-invalid case refuses overwrite. | test/adventure.test.js | Passed locally |
| G1 / account separation | Local working tree, Node 24 | Concurrent HTTP logins, then damage index | Separate IDs and saves. Invalid index preserved and login returns 503. | test/accounts.test.js | Passed locally. Full simultaneous gameplay open. |
| G1 / Siderium | Local server, 19 Dec 2026 | Two simulated wins, repair with full exploration flag, restart and re-entry | Completed nodes, location, HP, key count and seed retained | test/adventure.test.js | Passed locally. After an initial emulator exit, SpiralQA371 resumed seed 111650236, beat Jester Kouga at 20004 and returned to the map with 2317 HP and node status 3. Mobile return to chapter list remains unverified. |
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
| G5 / Survival entry | Local changes on fad3bc1, emulator-5554 | Challenge → Survival → Novice → 200 Gold | Waiting notification starts the lobby. Initial count 1 plus 80 animated portraits gives 81/81. | scratch/g5-81.png and test/survival.test.js | Entry and first-time module guide verified. The lobby count is simulated. |
| G5 / Survival combat | Emulator-5554, disposable save on 20034/20035 | Complete module tutorial, win first bout, continue | Round Win, top selection and second bout observed. Server credited a full match early in this run. | scratch/g5-combat.png, scratch/g5-win.png, scratch/g5-fight.log | Subsequent settlement fix tested by protocol only. Verify entry cost, repeat entry, bracket advancement and final payout on device. |
| G7 / Survival emulator crash | Android 37, emulator-5554 | Play second bout | Berberis mmap check failed, then GL thread aborted. | scratch/g5-native-crash.log | Open. Recheck on native ARM hardware. |
| G5 / Survival protocol | Isolated single-port server on 20017 | Login, open lobby, select equipment, request health | Three complete lineups, one-based top indices and bout begin response. Intermediate wins and losses leave the save unchanged. An unhandled ID survives a handled packet and health request. | test/survival.test.js | Passed locally. |
| G5 / Survival tournament | Disposable server save on 20017 | Simulate 81 → 27 → 9 → 3, replay final result, re-enter and lose | Each stage retains the race ID and advances the step. A completed tournament updates history and pays once. | test/survival.test.js | Protocol coverage only. Full device playthrough pending. |
| G5 / Survival payouts | Local server with normal currency | Win Novice, lose early in Novice and the next arena | RaceReward.json supplies 400 gold and a parts pack, 50 gold and 200 gold respectively. Replaying the final result leaves the save unchanged. | test/survival.test.js and scratch/g5-novice-ranks.png | Verified with protocol tests. Check daily limits on device. |

### Android 17 compatibility

Use spiral_warrior_mobile_v2.apk for the existing Render endpoint or spiral_warrior_16k_local.apk with ADB reverse on 20000 and 20001. Both preserve the supplied package ID and target SDK 30. These are sideload builds. API 37 runtime tests do not establish Play publishing eligibility.

On 19 Dec 2026 the mobile APK installed in place on SpiralWarrior (Android 17, 4096 byte pages) and reached the Enter screen with no reverse mappings. The installed SHA-256 matched `35bce0d92fedfdb5d8806fd1a88790a4564fc91b555507aebb72ab110774aa8d`. A temporary System UI warning cleared after selecting Wait. The old announcement showed a loopback address. Server revision 204c621 corrected it. This emulator check stopped before cloud login. See scratch/android17-4k-mobile.png.

The original ARM64 libraries had 64 KB LOAD alignment but 4 KB GNU RELRO boundaries. ZIP alignment alone and the manifest compatibility option both failed to load the engine on the 16 KB image. The packaging tool accepts only the inspected library hashes. It shifts ELF sections and relocation addresses while preserving executable sections and the complete protected ranges. Prefer a native source rebuild when available.

Build from the repository root with the existing local signing files. Keep the temporary files in scratch. The 16 KB outputs are the final artifacts.

```powershell
$env:SW_RECONNECT = '1'
foreach ($flavor in 'local', 'mobile') {
    $env:SW_SERVER_URL = if ($flavor -eq 'local') {'http://127.0.0.1:20000'} else {'https://spiral-warrior.onrender.com'}
    $env:SW_OUT_APK = "scratch/arm64-before-$flavor.apk"
    python scratch/build_apk_96.py
    if ($LASTEXITCODE) { throw 'Base build failed' }
    New-Item -ItemType Directory -Force "$HOME/Spiral Warrior Builds/Bases" | Out-Null
    $apk = "$HOME/Spiral Warrior Builds/Bases/spiral_warrior_16k_$flavor.apk"
    python tools/android_compat.py $env:SW_OUT_APK $apk
    if ($LASTEXITCODE) { throw 'Native packaging failed' }
    & "$env:LOCALAPPDATA\Android\Sdk\build-tools\36.0.0\zipalign.exe" -c -P 16 4 $apk
    python tools/check_android_pages.py $apk
    python scratch/verify_voice_build.py $apk "$HOME/Spiral Warrior Builds/Archive/spiral_warrior_voice_$flavor.apk"
}
```

### Survival recovery

On 20 Dec the RC3 phone showed 81/81 on Exploring while the saved stage was 4 with 3 players. The server now repeats the count every three seconds during later searches, including after reconnect, so a missed scene transition packet can recover. The initial lobby still fills to 81. Each completed stage reduces the field to 27, 9 and then 3. Individual bouts within a stage share the same field.

Render revision e4802fb passed a live QA protocol run across all four stages. The server returned slots 3, 2, 1 in order each stage, rotated both opponents, preserved the equipment grid and granted the final reward. All five local tests passed, plus a separate 111-second run with normal search timers. Phone rendering remains to be confirmed.

The server now waits for the phone's top choice after the equipment report. Each bout syncs the selected slot and two unused bot slots before sending the start event. The nine equipment cells and bout choices persist across reconnects. The four stages still use simulated opponents. For RC3 verification, pick slot three first and slot two next, then compare the spinning tops with the selection portraits.

On 19 Dec 2026 the local build completed two Novice bouts in race 1017 on SpiralQA371 (emulator-5554, Android 17 API 37.1 Google Play 16 KB image revision 9, two cores, host GPU). The emulator reported PAGE_SIZE 16384 and pageSizeCompat=0. After elimination the results screen showed 50 gold. Returning Home showed the balance increase from 100003599 to 100003649. The save recorded one loss and cleared the checkpoint. The simulated placement still uses the field size. The voice log records playback triggers without confirming audible output.

Evidence is in scratch/android17-16k-home.png, scratch/android17-16k-combat.png, scratch/android17-16k-bout2.png, scratch/android17-16k-result.png, scratch/android17-16k-return.png and scratch/android17-voices.log. The local server used scratch/g5-api30.json and scratch/g5-api30.log across the emulator comparisons.

The previous build on the Android 17 4 KB image hit a Berberis mmap failure after starting the second bout (scratch/g5-fixed-native.log). The separate SpiralQA30 Android 11 AVD showed missing artwork on both host and SwiftShader graphics. Forcing armeabi-v7a on that image crashed at startup. Keep each run on a disposable save and record the graphics mode.

The local 1.1.0.96 builder in scratch/build_apk_96.py applies tools/patch_reconnect.py when SW_RECONNECT is set to 1. This workspace uses the existing local signing setup and supplied client files. The patch runs inside patch_project_js immediately before packaging. It corrects the login scene check and handles a lost game socket without acting on stale close callbacks.

```powershell
python tools/check_reconnect.py
$env:SW_SERVER_URL = 'http://127.0.0.1:20000'
$env:SW_OUT_APK = 'spiral_warrior_reconnect_local.apk'
$env:SW_RECONNECT = '1'
python scratch/build_apk_96.py
python scratch/verify_voice_build.py $env:SW_OUT_APK spiral_warrior_voice_local.apk
```

The server saves the current stage, encoded race, phase and search deadline with the player. A reconnect with a nonzero reLoginKey restores the race data. The running client still owns the live physics and module selection. A fresh login clears the checkpoint because a newly launched client starts at Home. Completing a tournament removes the checkpoint in the same save as the rewards.

The protocol test restarts the server during a bout, after a stage win and during the following search. It compares the restored race byte for byte and replays the stage result. Both real-time search notifications passed with a restart during the second stage.

**Emulator recovery verified for two brief interruptions.** The previous voice build stalled at 23/18 during race 1015. With spiral_warrior_reconnect_local.apk on emulator-5554, restart the local server during the Novice module guide and again during combat. Both times the same app process logged in automatically. Race 1016 retained its encoded race data, advanced from search to playing and sent stage 1 ticks after the second restart. Evidence is in scratch/g5-fixed.log, scratch/g5-midcombat.log, scratch/g5-fixed-reconnected.png, scratch/g5-fixed-before.png and scratch/g5-fixed-after.png. The null CometService endpoint error still occurred separately. Long outages and full app restarts remain open.

The verified APK SHA-256 is `9766A138B849966B3E8E7C07738797BF66010EE7460AFB948271E1D42EB0D3D6`. Only assets/src/project.jsc differed from the local voice APK by entry CRC. The builder is ignored by Git. If restoring it from an earlier copy, insert this hook immediately before the return in patch_project_js.

```python
    if os.environ.get("SW_RECONNECT") == "1":
        import runpy
        js = runpy.run_path("tools/patch_reconnect.py")["patch_reconnect"](js)
```

Survival still uses a simulated bracket. The provisional timers allow 60 seconds for repeat entry and 49 seconds for later stages. The first tutorial has no deadline. Losing placement uses the starting field size for that stage. Entry fees are not deducted. Verify fresh app recovery, free entries and daily gold limits before enabling costs.

Mark a goal verified only after every applicable exit test passes on its target environment. Reopen it on regression. Prioritize lost saves, crashes and blocked progression before balance and presentation issues.

## Release checklist

- [x] 2.1.0 signed public and owner builds, split privileges, reset and PostgreSQL progression tests.
- [ ] Complete a fresh public installation walkthrough on hardware and verify recovery.

### Earlier releases

- [x] Publish the mobile RC tag and deploy the server revision. Verify live health, routing, login, Survival reconnect and result persistence across login on a QA account.
- [x] 19 Dec 2026. Local PostgreSQL passed transactional import, rollback, concurrent registration, stale-write rejection, Siderium battle and restart with inventory intact. Neon production schema dry run rolled back successfully. See [save migration](SAVE_MIGRATION.md).
- [x] 19 Dec 2026. Owner approved a fresh start. Initialized Neon production with player 10001 at revision 1. Verified 10 parts per slot and no cleared chapters by reading back the committed row.
- [x] Render deployed `e5661d1` with PostgreSQL. QA player 10002 simulated a Siderium win via WebSocket and reconnected with node 20004 completed and 2317 HP. Neon confirmed revision 6, map version 282964009. Player 10001 remained at revision 1. The live test covered reconnect only. Process restart was tested locally.
- [x] 19 Dec 2026. Render `bbc0de9` grants the active inventory on login. QA player 10002 retained node 20004 and 2317 HP across two cloud logins. Neon revision 8 matched 127 parts, 19 wallet entries, gold and diamonds. SpiralQA371 displayed 118/118 collectible parts. Local tests cover level rewards through level 7, duplicate claims and numeric save ordering at revisions 10 and 100. See [free play settings](SAVE_MIGRATION.md#free-play).
- [x] 19 Dec 2026. Render `7ae76a6` maxes equipment on login. Neon QA player 10002 revision 10 contained 127 level 15 parts, 9 emitters at their individual caps and 17 level 30 six-star cores. Two cloud logins retained node 20004, 2317 HP and player level 5. SpiralQA371 showed level 15 equipped and reserve parts.
- [x] Mobile RC2 (155) installed over RC1 (154) without uninstalling. The RC1 Forestia checkpoint had recorded completion at 20001 before a give-up cleared the run. The patched loader test uses seed 116755029 and covers a missing branch, a reload and a damaged layout cache. The device reopened the active Forestia run.
- [x] Physical phone, RC2 against Render and Neon. Forestia Normal battle 20001 changed from status 1 to 3 at revision 68. The phone returned to the map and advanced to 30003 at revision 70 with the same run version 282966416. Confirmed one successful battle return.
- [x] Mobile RC3 (156) installed over RC2 on the phone. All 515 audio assets decoded locally. RC2 logged native audio slot exhaustion on impacts. RC3 produced valid playback IDs for Button, Login, battle_Ranking and FB_maoxian. Verify audible results at nonzero Android media volume.
- [x] Render `52e51c2`, mobile RC3. Forestia at 39/100 DP showed the 20 DP milestone as claimed after reconnect and reopening Events. Existing claim 100 maps to group 12 bit 0. Partial chapter tasks now display saved counts. PostgreSQL tests covered retries without a second grant, locked milestones, multi-reward groups, high bits and restart.
- [ ] Verify a staging backup restore before signing off on full restoration.

- [ ] Record every player-facing feature as verified, missing, partial or an explicitly accepted substitute. No unexplained gaps, blocked progression, reproducible crashes, duplicate payouts or data loss remain.
- [ ] Run a fresh account from tutorial through endgame and repeat representative paths on an upgraded save. Verify the local and cloud builds on the emulator and an authorized physical device.
- [ ] Test two accounts concurrently and during network interruption. Verify cloud save durability, rollback and restore on a staging copy.
- [ ] Review legacy ads, purchases, analytics and external services. Keep unavailable services clearly labeled. Never represent a simulation as a live transaction. Document unavailable features in the release notes.
- [ ] Run clean installation and in-place upgrade tests. Record APK hashes, server revision, data version, build commands, test results and known limitations. Keep signing keys and private saves outside the archive.
- [ ] Verify a staged release, deploy with authorization, check the running version, then repeat login, battle, save and reconnect tests. Roll back if a critical check fails.

**Full restoration** requires evidence for the entire agreed playable scope. If essential original behavior remains unavailable, label the build a partial restoration and list the gaps explicitly.

### RC3 emulator follow-up

The RC2 win and both new rematch costs survived a restart. Investigate the Android 17 emulator ARM translation crash after consecutive battles. Verify a timed chest after a live win and confirm its timer survives relaunch. Promotion and chest deadlines have automated coverage.

### 2.2.0 closeout

Public 166 and owner 167 were packaged and checked on 20 December 2026. Only public RC3 was exercised in the emulator. Both final APKs still need device smoke tests. Retain the RC3 follow-up above. Use the matching edition for updates and keep the private owner APK off shared storage.

Shogun 2.2.0 (167) installed over owner 2.1.0 and launched on the phone. Public 166 is stored separately under `$HOME/Spiral Warrior Builds/Public`. The editions share an Android package ID. Keep the public build on separate devices.

### 2.3.0 public playthrough - 20 December 2026

Public 166 on SpiralQA371 user 10 passed starter setup, first victory, Behemoth upgrade, registration, interrupted match retry and the first chest claim. After a translation crash the guide advanced to Adventure. Manual re-entry against the same opponent restarted the match without spending a second ticket. Round progress did not resume. Neon saved level 3, 35 XP, 40,080 gold and ten parts. The original First Class map reopened.

Next play through First Class and Chapter 1, checking map position after each battle and restart. The Android 17 translation crash, uninterrupted tutorial path and live timed chest remain open.

### 21 December 2026 - 2.3.0 RC2 testing

RC1 recovered First Class on update, returned to the correct map after a victory and saved both repairs. Route tests cover an intact Chapter 1 layout, a missing branch and a disconnected boss. The builder now checks that the start can reach every cached node before applying events. A damaged cache triggers regeneration from the server seed. These checks do not establish the cause of the reported chapter list return. RC2 also unregisters the login callback on scene destruction. Android 17 emulator translation failures remain open.

Public RC2 cleared First Class (three wins), entered Forestia, recovered the pending opponent after a crash and returned directly to the map after a 1-0 win. A full app restart kept the cleared node and four keys. The reported forced replay did not reproduce in this emulator check. Next verify a Forestia elite battle with reward selection and the chapter boss. At the time of the RC2 test, the phone ran owner 2.2.0. See [RC2 checksums](releases/mobile-2.3.0-rc2.json).

### Public Adventure balance - [2.3.0 RC3](releases/mobile-2.3.0-rc3.json)

Only the public campaign applies temporary minimum part levels to the chosen team. Each minimum is the rounded-down midpoint of the elite and boss levels for that chapter and difficulty. Stronger parts keep their levels. Normal chapters 1 and 2 use 3 and 7. Training, special maps, permanent inventory, PvP and the owner build are unchanged. Existing saves retain current HP. Starting a new run uses boosted max HP. All 30 chapter and difficulty rows passed the formula tests. Live gameplay verification is separate.

### Public Adventure balance - [2.3.0 RC4](releases/mobile-2.3.0-rc4.json)

RC3 passed the normal and elite fights but lost at Venus with a damaged lineup. RC4 supersedes the midpoint rule. Its temporary floor is the chapter boss part level plus one (Normal Forestia 5, Chapter 2 level 9). Only the battle and map lineup use this PvE level. No permanent upgrades, currencies or account levels are granted.

RC4 cleared Forestia Normal on the emulator with the starter team, including a 1-0 win over Venus. Chapter 2 remained unlocked on restart and the first Siderium win returned to the correct map. Compare the Chapter 2 boss with the opening power gap before final release. Chapters 3–10 and harder difficulties have formula coverage only. The Android 17 translation crash remains open. The long-idle reconnect panel counted seconds past 18 without recovery. Investigate a timeout and return-to-login action.
