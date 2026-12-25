# Restoration change log

## Public 2.3.0 RC9 (184) - 25 December 2026

- Accounts & recovery adds optional password linking and a guest shortcut. Existing installs keep device access. New players still create a save by choosing an unused name and pressing Enter.
- A recovery transfer clears password access and previous device links. Shogun stays private.

## Public 2.3.0 RC8 and server fixes - 25 December 2026

- Tap the username field to open the Android keyboard. Use name or Done applies the text. Cancel keeps the previous name. Numeric names use the normal account route and URL-sensitive characters are encoded.
- Fixed incorrect insufficient-resource errors when upgrading parts with starting levels above one. Existing saves are corrected at login.

## RC8 server work - 23 December 2026

- Merchant stock now uses the player level and one eligible offer per slot. Refresh costs 200 gems when stock changes, or zero with unlimited currency. Fixed shelves keep purchase limits. Corrected the daily countdown and cleared old item names during refresh.

- Restored achievement progress, score and reward claims for supported conditions on existing clients.
- One claim pays all earned tiers of that achievement. Repeated requests refresh progress without paying the same tier again.

## RC8 server work - 22 December 2026

- Enforced purchase limits, listing availability, prices and Time Slider costs. Fixed bundle discounts and calendar resets.
- Shop gifts now pay their contents. Added lottery repeat checks and fixed the starter guarantee counter.

## Android 2.3.0 RC7 - 22 December 2026

- Added optional Currency, Energy and Materials switches under Settings > Gameplay. All default to off on public accounts. Preferences follow the account across devices.
- Preserved earned balances, upgrades, level progression and Adventure progress. Assisted accounts return no shared rank. Private Shogun controls are unchanged.

## Android 2.3.0 RC6 - 22 December 2026

- Capped Adventure repairs at maximum HP and applied the revival penalty separately to each top.
- Corrected the server key countdown for the client clock. Existing refill schedules stay unchanged.
- Verified Siderium Normal completion across a cold restart on public QA. Chapter 3 still requires GP 25.

## Android 2.3.0 RC5 - 21 December 2026

- Restored missing Adventure branches, rejected disconnected layouts and removed a stale login listener.
- Added temporary public campaign levels based on the chapter boss. The starter lineup cleared Forestia Normal in RC4.
- Added an 18-second reconnect timeout with a retry or return-to-login prompt. RC5 recovered a Siderium save after a network outage.
- Built public 176 and private owner 177. See the [public manifest](releases/mobile-2.3.0-rc5.json). Stable 2.2.0 stays available while campaign and emulator testing continues.

## Android 2.2.0 - 20 December 2026

- Built public 166 and private owner 167 from the RC3 gameplay baseline.
- Stream large assets during packaging and verification. Keep temporary owner APKs outside the project.
- See the [public release manifest](releases/mobile-2.2.0.json) for checksums.

## Public 2.2.0 RC3 - 20 December 2026

- Count each defeated opponent once and keep the challenge button hidden after reconnecting.
- Settle direct promotions and daily simulated divisions with the game's rank and reward tables.
- Start timed chest unlocks after the tutorial. Validate remaining time and diamond balance on the server.
- Route higher divisions through the game server. See the [RC3 release manifest](releases/mobile-2.2.0-rc3.json).

## Championship server updates - 20 December 2026

- Send the competition gold cap and daily progress to the public client.
- Save Championship results, spend tickets and grant a claimable chest on a win when space is available. Ignore repeated claims.
- Include equipped parts in the player's display data for the standings screen. See [emulator evidence](WORKLOG.md).

## Mobile 2.2.0 RC2 - 20 December 2026

- Guard against two simultaneous training prompts and clear the reserved owner suggestion on public login.
- Render df79c03 now uses table prices and consumes upgrade pieces. See [RC2 manifest](releases/mobile-2.2.0-rc2.json).

## Mobile 2.2.0 RC1 - 20 December 2026

- Added single-use public recovery codes, device transfer and prior session revocation. Shogun stays on the private build.
- Award all level rewards when XP crosses several thresholds at once. See [verification history](WORKLOG.md).

## Mobile 2.1.0 - 20 December 2026

- Public code 158 starts at level one with training, limited equipment and earned currency. The private code 159 update preserves Shogun and enables owner-only grants.
- Production now verifies device credentials and signed sessions. Older clients require an update. Eight non-owner saves received fresh revisions.
- Survival repeats the count while Exploring. The phone displayed 27/81 after the first stage.

## Mobile 2.0.0-rc4 - 20 December 2026

Short effects use Android SoundPool with engine fallback. The [RC4 manifest](releases/mobile-2.0.0-rc4.json) records the installed predecessor.


## Mobile 2.0.0-rc3 · 19 December 2026

- Limit concurrent short sound effects to 12. Repeated loops released by the same source stop before replacement. If Android refuses a sound, retry once after releasing the oldest tracked short effect. Music and character voice clips remain outside the queue.
- Use the bundled Button clip when an ordinary button lacks its own sound. Play a short impact on top selection. Preserve the effects mute setting and the RC2 Adventure fix.
- Test with `node --test test/audio.test.js` and `python tools/check_adventure_layout.py`. The release build uses `python tools/mobile_v2.py` with `SW_AUDIO_QA` unset.

## Mobile 2.0.0-rc2 · 19 December 2026

- Save the Adventure map layout per player, chapter, difficulty and seed. Restore visited events, choices and HP from the server. If a legacy map lacks a saved branch, reconnect that branch to a nearby grid instead of abandoning the run.
- Keep manual Give Up, defeat and expiry behavior. Build with `python tools/mobile_v2.py` and exercise the patched loader with `python tools/check_adventure_layout.py`.

## Workspace maintenance · 19 December 2026

- Removed 5,924,175,762 bytes of downloaded emulator archives, generated DEX reports, obsolete build intermediates and caches. Verified all 16 files in the mobile release manifest before cleanup.
- The ARM64 packaging and V2 release tools now use temporary directories and replace the output only after validation. Both mobile APKs reproduced their recorded hashes.
- Docker builds include the Node server, legacy save fixture and 22 JSON tables. Local runtime saves, raw tables, signing files and APKs stay outside the image.
- Prepared robot pools and indexed Survival reward tiers at startup. All three server tests, the reconnect check and an isolated container health check passed.

## Mobile 2.0.0-rc1 · 19 December 2026

**spiral_warrior_mobile_v2.apk** updates the existing Android installation to version code 154. The earlier voice, reconnect and 16 KB builds all used 153. The in-game label still shows the original content version 1.1.0.96.

### Mobile changes since the voice build

- Fixed the login scene check and reconnect handling after an unexpected socket closure.
- Aligned both supplied ARM64 libraries and their read-only segments for Android 17 devices with 16 KB pages. Preserved the native executable sections and voice assets.
- Retained the package ID, existing signing identity, target SDK 30 and Render endpoint. The release candidate changes only the manifest inside the tested 16 KB mobile archive.

### Server changes in 0805104, deployed with 204c621

- Restored Survival entry, equipment selection, three-player bouts, four simulated stages, completion rewards and repeat entry.
- Added active-session checkpoints, corrected round scoring, and prevented repeat settlement. Health checks retain the last unhandled request ID.
- Added tests for Survival, server restarts and reconnect handling. Render now reports the deployed revision and sends an announcement without the misleading loopback address.
- Verified the live server revision, HTTPS area routing and secure WebSocket. A new cloud QA account recovered the same Survival race after reconnect and retained a single loss after elimination and fresh login.

### Verification and remaining work

- The visible SpiralWarrior emulator on Android 17 with 4 KB pages accepted the in-place update from 153 to 154. The install timestamp and existing user name were preserved. The installed APK hash matched the release file.
- The local 16 KB base build completed two Survival bouts, recorded a loss, granted 50 gold and returned Home on Android 17. The mobile release candidate has not been tested on a physical phone or through a cloud battle.
- All three server tests and the client reconnect check passed. The APK passed archive and native alignment checks. All 11,899 entries were compared with the base mobile APK and all 4,215 CDN assets were verified.
- Open issues include cold-start tournament recovery, entry costs, daily limits, simulated losing rank, the CometService error and cloud save durability across instance replacement.

### Rebuild and traceability

Run `python tools/mobile_v2.py` from the repository root with the exact verified mobile base and existing local signing files. Run `python scratch/verify_voice_build.py spiral_warrior_mobile_v2.apk spiral_warrior_16k_mobile.apk` to verify the archive. Follow [RESTORATION.md](RESTORATION.md) for base packaging.

The [release manifest](releases/mobile-2.0.0-rc1.json) records SHA-256 hashes for the builds, supplied inputs, certificate and local build tools. Git tracks source changes and release metadata. Keep APKs, original assets, private signing material and saves outside Git.
