# Restoration work log

Add a dated entry for each work session and update it as changes are tested, deployed or blocked. Record the build, evidence and next check. Keep credentials, recovery codes and raw player data out of this file.

## Roadmap

| Target | Scope | Status |
| --- | --- | --- |
| 2.1 | Starter accounts, owner isolation, training and earning XP | Deployed. Public phone walkthrough pending |
| 2.2 | Account recovery, device changes, registration, onboarding, levels 1–40 | In progress |
| 2.3 | Adventure chapters, bosses, difficulty, Survival and end rewards | Partial |
| 2.4 | Economy, upgrades, boxes, shop, daily and progression rewards | Partial |
| 2.5 | Championship, leagues, events and remaining modes | Partial |
| 2.6 | Multiplayer synchronization, matchmaking, friends, chat and clubs | Partial |
| 2.7 | Battle accuracy, audio, Android compatibility, stability and performance | Partial |
| 3.0 | Backup drills, result validation, concurrent load, distribution and release checks | Pending |

## 2026-12-20

- Baseline 2.1.0, Render 366fd04. Six tests passed including PostgreSQL. The private update reached Home on the connected phone. Public training still needs a full device walkthrough.
- Started 2.2. Public accounts use installation keys. Losing app data currently prevents login. First goal is a single-use recovery code with server-side revocation of the old login. Keep the owner excluded.
- Added public recovery controls and server-side transfer. Local PostgreSQL checks covered code replacement, replay, device access and owner isolation. Added tests for all XP boundaries and multiple level rewards in a single save.

- Deployed f91213b to Render and confirmed PostgreSQL health. QA 10002 moved between two test keys. The server denied replay, login and authentication on the old key. The new key received a session. No gameplay progress was reset.
- Eight tests passed with PostgreSQL, including all 39 transitions from level 1 to 40, the level cap, one-time rewards and revocation of open and cached sessions. Public RC1 code 160 passed signing and alignment. The connected phone remained on the private build.
- Next check the two Android dialogs on a public phone, finish training and move that save. Review account registration, recovery without a code and level pacing before general release.
- Public QA moved to the SpiralQA371 emulator by request. Verified the 2.2 RC1 APK against its release SHA-256 before installation. Keep the physical phone on the private owner edition.
- RC1 ran on Android 17 with 16 KB pages. Restored QA 10002 via the public dialog, completed the launch and ultimate tutorial, and verified victory, 5 XP, level 2 and 20,000 gold in Neon. Found duplicate introduction prompts and a reserved name left from RC3. Built RC2 with an intro guard and cleared the reserved suggestion.
- On RC1 the first Behemoth upgrade charged 1,000 instead of 20 gold and kept the pieces. Fixed the server using ItemUpgrade.json. All eight tests passed, including the 19,980 gold balance, one remaining piece and rejected retry. Render df79c03 confirmed healthy. The pre-fix QA purchase remains at 19,000 gold.
- Signed RC2 (162) installed in place on SpiralQA371. The public Create dialog issued a code, login retained level 2 and Behemoth level 2, and the guide resumed at Championship registration. No changes to the phone. Still pending a fresh RC2 introduction check, Championship and the legacy Comet and CDN errors seen in logs.
- Public RC2 reached Championship registration and the Bronze I opponent list. Reproduced a blocking gold warning before the first challenge. Added the level-specific daily limit and competition-only earnings to login and level changes. Nine tests passed including PostgreSQL, partial payouts, XP at the cap and the UTC reset.
- Render 707b654 cleared the gold popup on RC2. Won 2–0 but the separate Championship result was only echoed, so the tutorial chest was empty. Implemented matching entry and result records, voucher spending, saved chest drops and single-use claims. All nine tests passed, including a level-three bonus from the first chest. Chests currently open immediately. Ranking and season settlement remain incomplete.
- Render befcc51 and RC2 verified on SpiralQA371. The tutorial resumed at Adventure and saved the Over flag. A fresh 2–0 Championship win spent one ticket and paid 50 gold. Home showed the chest. Opening it paid 50 gold, four part entries and the level-three bonus. Neon recorded 35 XP and 39,100 gold, with no remaining chest. Fixed missing player lineup fields behind NaN standings levels and added a nine-part display test.
- Render c64ca4b confirmed healthy. After restarting public RC2, QA 10002 kept level 3, 39,100 gold, nine tickets, one win and an empty chest slot. Standings now show three correct tops and levels 2/1/1. Nine tests passed. Next verify a fresh uninterrupted tutorial, promotion, seasonal rankings and timed chest behavior.
- Started public RC3 (164) Championship checks. Replaced raw win counts with opponent flags, migrated earlier wins and implemented table-based division movement, UTC+8 daily results, simulated standings, and timed chests. Twelve local tests passed with PostgreSQL including five wins, one-time settlement, all 31 rank limits, locked chest rejection, single timer and deadline checks. APK signature and 16 KB alignment passed.
- Render 1905dec and public RC3 v164 on Android 17 SpiralQA371. Upgraded from RC2 with the first win protected. Two 0-2 losses awarded 20 gold each and advanced the QA player to level 4. After the second match the emulator aborted in libndk_translation.so (Berberis MmapImplOrDie). Relaunched and verified 59,140 gold, one win, seven tickets and both two-ticket rematches against Neon. Next check a timed chest after a win and repeat long sessions. No owner device changes.
- 20 December 2026 closeout. Built public 2.2.0 (166) and private owner 2.2.0 (167). Streamed assets in 1 MiB chunks and moved private build staging outside OneDrive. All 12 tests passed including PostgreSQL. Verified v2 signatures against previous builds for API 24+, 16 KB alignment and archive contents. Public differs from RC3 only in AndroidManifest.xml. Owner differs from public only in manifest, login script and classes6.dex. No installation, server change or save edits. Stopped disposable PostgreSQL.
- Installed owner 167 in place on the CPH2613 and confirmed the game opened. Moved 14 root APKs to Spiral Warrior Builds under the home directory (one public, two bases, eleven archived). Updated builder paths. Owner stays in the private directory.

### 20 December 2026 - 2.3.0 public playthrough
- Verified the public 166 checksum and updated emulator-5554 over RC3. Created separate Android user 10 (SW230QA) for first launch while preserving user 0. The first cold start took several minutes before showing the announcement.
- Neon confirmed a new level-one account with no gold or diamonds and three complete tops. The intro, launch and Ultimate tutorials led to a 1-0 victory, level 2, 5 XP and 20,000 gold. Behemoth upgraded to level 2 for two of three pieces and 20 gold. Bronze I registration showed ten tickets. Added a save round-trip test covering all nine starter parts and the empty wallet. All 13 tests passed including local PostgreSQL.
- Public 166 on Android 17 reproduced the libndk_translation.so Berberis mmap abort in round two. The pending opponent survived login. The guide redirected to Adventure, where First Class opened. Returning to the original Championship opponent restarted team selection without charging another ticket. Added a PostgreSQL reconnect and ticket regression. All 13 tests passed again.
- Retry won 2-0. Neon cleared the pending match, kept nine tickets and granted 50 gold and one chest. The chest awarded 50 gold, one new part and three duplicate pieces plus the level-three bonus. The app and Neon agreed on 40,080 gold with no chest left. Re-entered the original First Class map. No owner changes.
- First Class on public 166. Android 17 translation aborted while loading the first enemy. Restart recovered the same map version, node 20002 and module. After one lost round and a win the game returned directly to the map with the enemy cleared and damage retained. The next enemy loaded at 30004.

### 21 December 2026 - Chapter 1 recovery
- First Class node 30004 survived a second Berberis crash. Reproduced a separate disconnected-cache issue with a Chapter 1 fixture. Validate connectivity before restoring events and fall back to the original seed. All 15 tests passed including PostgreSQL. Built public 2.3.0 RC1 (168) in the QA folder. SHA-256 c0f04e9b3483b88e6449cd2da54cc87eea1b95ab060f2ab2150a7c8612a84974. Verified v2 signature and 16 KB alignment. Installed over 166 on emulator-5554 only.
- RC1 returned to node 30004 after login. Won the encounter, returned to the map and confirmed status 3. Repair stations saved 650 HP and then 1950 HP for Behemoth. Android translation crashed during the boss fight. Neon retained the boss node 50003 and HP 1950/3195/0. A separate checkShowLoginBtn TypeError after scene teardown led to a listener cleanup in RC2.
- Public 2.3.0 RC2 (170) installed in QA user 10. SHA-256 47ac9fc0497256bd4f4bb5cf039b790a2cc87861baa20e5a30f613ca89a22219. Signature and 16 KB checks passed. All 16 automated tests passed. No stale login callback in the first RC2 session. Won First Class boss and finished with 7/8 explored and three wins. Started Forestia with one key. Neon stored node 40001 before a Berberis abort loading the next fight.
- RC2 resumed Forestia at the pending enemy after the emulator crash. A 1-0 victory returned directly to Forestia and awarded 100 gold. A deliberate app stop and relaunch restored the same map version, cleared node 40001, 2,424 HP, 61,480 gold and four keys. No extra key, gold or entry. The separate client loader test now models a connected route and passes missing, restart and corrupt-cache cases. Physical owner device unchanged.
