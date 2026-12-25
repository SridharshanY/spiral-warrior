# Spiral Warrior (`com.oversea.spinarena`) Local Revival & Preservation

Use the [restoration workflow](RESTORATION.md) for current goals, verification steps and release criteria. The earlier roadmap below is historical.

## Android builds - 25 December 2026

The stable public APK remains 2.2.0. [Public 2.3.0 RC9](releases/mobile-2.3.0-rc9.json) is the account update (184) in the Public and QA folders. The private owner candidate RC5 (177) stays outside the project. Keep each edition on its own device.

### Username and upgrade fixes

Install public RC9 over the existing public app. Keep the app data. Tap the username field, type or paste a name in the Android dialog, choose **Use name**, then **Enter**. Use the same account name to continue an existing save. New players can choose an unused name and tap **Enter** or select **Accounts & recovery** and use the guest save.

To play on another device, first return to the login screen on the original installation. Choose **Accounts & recovery** and **Add password to existing save**. Use 15 to 128 characters. Create a recovery code and store it privately. On another device choose **Sign in with password**, then **Enter**. Up to five installations can access the same save. Play on one device at a time.

**Restore save** consumes a one-time code on a different installation, disconnects previous devices and clears the password. Set a new password and create another code afterward. A username alone cannot restore a save. There is no email reset.

Restart the game to correct older parts saved below their starting level. The server preserves fragments and higher upgrades. Thunderclap starts at level 3 and needs two fragments and 100 gold for level 4.

### Optional resources in public RC9

On Home, open the right-hand menu, then choose **Settings > Gameplay**. Each switch saves to the signed-in account. New and existing public accounts start with all three off.

- **Currency** covers gold and gems.
- **Energy** covers Adventure keys and stamina.
- **Materials** covers fragments for owned top parts. It does not unlock missing parts.

The large displayed amounts are temporary. Turn the switches off to see your earned balances again. Rewards and upgrades persist. Level requirements, story progress and shop limits still apply. Assisted accounts have no shared rank while a switch is enabled. Championship against bots remains available. Turn switches off before returning to an older app that lacks the controls.

### Adventure and reconnect walkthrough

1. Finish First Class, then spend one key to enter Forestia. In public RC9, each equipped part temporarily uses at least the chapter boss level plus one. Stronger parts keep their level. By default, upgrades outside Adventure use pieces and gold.
2. After a win, tap Back, collect the reward and make any required choice. Check that the enemy is cleared and the same route remains visible. Repair damaged tops before the boss.
3. Defeat Venus and finish the story. Confirm Siderium unlocks. After reopening the game, enter Adventure to resume your active run.
4. If the connection stalls, the reconnect panel should offer recovery after 18 seconds. Restore connectivity and tap OK to retry. Cancel returns to login. An interrupted battle may restart from team selection.

## Android 2.2.0 builds

The [work log](WORKLOG.md) tracks every release target and test session. The public recovery build is `$HOME/Spiral Warrior Builds/Public/spiral_warrior_public_2.2.0.apk`. Check its [release manifest](releases/mobile-2.2.0.json) before installing. Use it only on a public account device. It shares the owner app package name. Install only the matching edition over an existing save. Both are ARM64 builds with v2 signatures requiring Android 7 or newer.

Championship standings use simulated rivals. The tutorial chest opens immediately. For later chests, select a chest on the home screen to start its timer. Only one timer can run at a time.

### Move a public save

1. Sign in at least once. On the original phone, reopen the login screen and select **Create code / Restore save**, then **Create code**. Enter the login name, which may differ from the nickname.
2. Keep the single-use code private and separate from your phone. Creating another code invalidates the previous one. Anyone with this code can take control of the account.
3. On another installation open **Create code / Restore save**, select **Restore**, and enter the entire code including the dash. The game displays the account name to use for login. The previous installation loses access.
4. Check your level and inventory, then create a replacement code. Without a valid code or the original installation, recovery needs administrator assistance.

The server transfer passed a live QA check. The public restore and code creation controls worked on the Android 17 emulator. This flow excludes Shogun.

## Android 2.1.0 public preview

The previous public build is stored under `$HOME/Spiral Warrior Builds/Archive`. Its [release manifest](releases/mobile-2.1.0.json) records the SHA-256 digest. The private owner update contains a sign-in credential. Keep that file and the owner key private. Older clients cannot sign in to the live server.

### First game

1. Install the public APK and choose a unique account name. Keep the installation and its app data. The first login links the name to a key on this device. Update to 2.2.0 and create a recovery code before changing devices.
2. Read the introduction, follow the launch prompts and complete the training battle. A starter has three level-one tops, a launcher, 100 energy, five Adventure keys and three Secret Area keys. Gold, diamonds and special coins start at zero.
3. The training win grants 5 XP and three pieces for the first top. Level two awards 20,000 gold. Earn XP through matches and first clears, or complete the displayed level tasks. Part upgrades consume the displayed gold and pieces. The first Behemoth upgrade costs 20 gold and two pieces.
4. In Adventure, select a reward after battle and return to the map. In Survival, choose a different top each round. The field goes from 81 to 27, 9 and 3 as you advance through stages.

See [save handling](SAVE_MIGRATION.md), [test status](RESTORATION.md) and [changes](CHANGELOG.md). The notes below describe older builds unless marked current.

## Local verification on 2026-12-17

The installed APK on `SpiralWarrior` matched `spiral_warrior_local.apk` by SHA-256. The emulator reached Home through Server 1 using a copy of the existing save. All 4,215 CDN files matched their manifest sizes and CRC32 checksums. All ten APK archives passed ZIP integrity checks. This run used the existing APK.

The server now persists player data in `server/saves/player_<id>.json` and can migrate the legacy save. Set `SAVE_FILE` to a disposable copy for isolated testing. Unlimited currency defaults to enabled. Use `UNLIMITED_CURRENCY=0` for economy tests.

The local `scratch/test_ws_smoke.js` script targets WebSocket port 20011 by default. Run it against a separate server with HTTP port 20010, WS port 20011 and a disposable save. It changes player progress. The script exercises shop refresh, chapter and PvE results, roguelike progression, championship queries, upgrades, Lucky Card and robot races. UI coverage remains limited to startup and login in this run.

## 1. Repository / Workspace Layout

- `spiral_warrior_local.apk` (`379,945,027` bytes) — Self-contained v2-signed universal APK (`armeabi-v7a` + `arm64-v8a`) built from official global `1.1.0.96` base + `NewAssets` + all `4,215` streamed CDN assets, patched to connect to `127.0.0.1:20000` (HTTP) and `ws://127.0.0.1:20001` (WebSocket).
- `server/`
  - `server.js` — Zero-dependency Node.js HTTP (`20000`) + WebSocket Protobuf (`20001`) local server with in-memory `playerState` (`id: 10001`).
  - `proto.js` — Extracted `protobufjs` definitions (`PlayerDbDataProto`, `X3ComDef`, `Logic`) from the client.
  - `data/` — AES-decrypted JSON game tables + raw `.dat` sources from `1.1.0.96`:
    - `Item.json`, `TopPartData.json`, `ShopItem.json`, `LuckyLottery.json`, `Chance.json` (plus `.dat` originals).
- `xapk/` — Extracted contents of `Spiral+Warrior_1.1.0.96_APKPure.xapk` (`com.oversea.spinarena.apk`, `NewAssets.apk`, `manifest.json`, `icon.png`).
- `cdn_153/` — All **4,215** original global `1.1.0.96` LeBian streamed resources (`assets/res/...`, ~536.1 MiB, verified against exact byte sizes and CRC32s from `assets/lbresinfo`).
- `apk/` — Earlier `1.1.0.89` split APKs (`base.apk`, `split_config.arm64_v8a.apk`, `split_NewAssets.apk`) and Chinese `luoxuanyongshiv110.apk` (`com.dianhun.SpinArena` `1.1.0.132.1118`). Kept as reference only; replaced by genuine global `1.1.0.96` + `cdn_153/` in the current build.
- `scratch/` — Build, recovery, and analysis scripts + decrypted JS and screenshots:
  - `fetch_cdn_153.py` — Multi-threaded downloader + CRC32 verifier reading `cdn_153_manifest.json`.
  - `build_apk_96.py` — **Active APK builder** producing `spiral_warrior_local.apk` from `xapk/` + `cdn_153/`.
  - `js_96/project.js`, `js_96/settings.js` — Decrypted JS bundles from `1.1.0.96`.
  - `worldconfig_96.dat` — Extracted `WorldConfig` from `1.1.0.96` `NewAssets.apk`.
  - `build_apk.py`, `merge_assets.py` — Legacy `1.1.0.89` + CN Cocos 2.4 -> 2.1.3 merge pipeline (superseded by `build_apk_96.py`).

---

## 2. What Has Been Done & Verified

### Client & Asset Recovery
1. **Replaced CN fallback/converted assets with 100% original global `1.1.0.96` assets**:
   - Parsed `assets/lbresinfo` and `assets/tryflag` from `xapk/com.oversea.spinarena.apk` (`gameres/trialres/800643/153/aab10b12520b3c6598639a04e5dc4121/`).
   - Downloaded and CRC32-verified all `4,215` missing files (`536.1 MiB`, `0` failures) from the still-live LeBian CDN (`rcdnaws.loveota.net`, fallback `rcdnukd.loveota.net`).
   - Built `spiral_warrior_local.apk` (`11,899` total entries) with uncompressed/aligned `.so` and `.mp3` assets, stripped LeBian providers/init from `AndroidManifest.xml` (`com.excelliance.open.LBApplication` -> `com.dh.analysis.channel.adjust.Application`), and v2-signed with a local debug certificate (`scratch/debug_*`).
2. **Client Patches (`build_apk_96.py`)**:
   - Patched `WorldConfig` (`assets/res/raw-assets/9e/9e954995-38e3-41f1-962b-b6211e096599.dat`) so `LoginUrl`, `QueryAreaUrl`, `updateUrl`, and `updateSpareUrl` point to `http://127.0.0.1:20000/`.
   - Patched `project.jsc` (`clientTypeCfg = i.DebugTest`, `LoginScene.isShowNative() -> false` so account box + `Enter` work without DHSDK, LeBian JSB reflection calls no-op, notice/telemetry URLs redirected to `127.0.0.1:20000`).

### Server Protocol Implementation (`server/server.js`)
- **HTTP (`:20000`)**:
  - `/area/list*`, `/area/data*` (`X3ComDef.areaRet`, base64-encoded), `/login`, `/auth/es` (issues HS256 JWT with `code: 1`, `playerid: 10001`, `entry: ws://<host>:20001`), `/update/NoticeEng.txt`, fallback JSON.
- **WebSocket (`:20001`)** (binary frames: `[uint32BE totalLen][uint16BE protoId][protobuf payload]`):
  - `ECS_LoginNode` (`1111`): Syncs initial blobs `1..8` (`PlayerDataProto`, `PlayerInfoProto`, `AllStaticShopProto` populated from `ShopItem.json` `shopType === 2`, empty `RaceProto`, `RogueLikeInfoProto`, `SecretAreaInfoProto`, `DataToolProto`, `ForbiddenInfoProto`) + `ESC_Login` (`129`, `E_OK`).
  - `ECS_Tick`, `ECS_Echo`: Heartbeat/echo acks.
  - `ECS_ItemOpr` (`135`): Part leveling (`itemOpr === 1`), decrements gold, resyncs `PlayerDataProto` + sends `ESC_ItemOpr` (`itemOprRet: 11`).
  - `ECS_InformationOpr` (`159`): Nickname update (`4`), lineup team/slot/part editing & leader assignment (`7, 8, 9, 10, 12`), resyncs `PlayerDataProto` + `ESC_InformationOpr` (`code: 1`).
  - `ECS_BoutOpr` (`139`): Bot quick race (`10` `E_RACE_ROBOT_GAME`, `11` `E_RACE_NEW_ROBOT_GAME`) sending `RaceProto` (`blob 4`) + `ESC_BoutOpr`; bout end (`13`/`14`) awarding `+500` gold; race tick (`4`).
  - `ECS_Lottery` (`227`): Spiral Mart Mystery Box gacha (`1x` and `10x` pulls) with currency deduction (Tickets `5000` or Gold `1227894833`), weighted & recursive `Chance.json` unboxing, pity/allowance tracking (`Allowances`, `LotteryInfo`), `PlayerDataProto` sync, and `ESC_Lottery` (`228`, `SC_GetItems` `BoxList`).
  - `ECS_ShopOpr` (`137`): Static shop purchases (`ShopItem.json`), discount calculation, Diamond/Gold/Special-currency deduction, `LimitEvents` purchase counters, recursive box opening, `PlayerDataProto` sync, `ESC_GetItems` (`143`, `GIF_SHOP`), and `ESC_ShopOpr` (`138`, `E_SHOPRET_SHOPPING_OK = 6`).

### Historical verification on the original test build
- Boot -> Notice popup -> Login screen (`VER: 1.1.0.96`) -> Home (`MainScene`).
- `Upgrade` tab (`Parts collected 30/118`), `Combo` tab (`Team A`, part previews), and `ChangePartUI` (clean EN layout, live part swapping & stat diffs).
- **Practice Battle (`Combo` -> `Try out`)**: Loads full 1v1 stadium, swipe-to-launch works, spinning tops clash with bursts/skills/effects vs `Rival Bot`.
- **Spiral Mart Gacha (`Home` -> `S-Mart`)**: Verified `30` starting tickets, `Draw 10` unboxing animation + 10-card flip grid (`Newbie Limited` banner auto-retires upon completion to `Standard`), pity bar (`10/20`), and `+` Ticket purchase (`10` tickets bought for `2,000` Diamonds -> `7999` Diamonds, `30` Tickets).

---

## 3. Current build and verification

Run from the project root with the existing base APK, local signing files, JDK, Android SDK platform 34 and build tools 36.0.0. Set JAVA_HOME and ANDROID_HOME. The public build is the default.

```powershell
Remove-Item Env:SW_OWNER, Env:SW_AUDIO_QA -ErrorAction SilentlyContinue
npm.cmd run check
npm.cmd test
python tools/check_adventure_layout.py
python tools/check_reconnect.py
python tools/mobile_v2.py
Get-FileHash "$HOME/Spiral Warrior Builds/QA/spiral_warrior_public_2.3.0_rc9.apk" -Algorithm SHA256
```

The current builder produces 2.3.0 RC9 for QA. Keep 2.2.0 available during Chapter 2 and stability testing.

Set TEST_POSTGRES_URL to a disposable local PostgreSQL instance for the integration test. Keep production credentials out of tests. Local JSON mode is for isolated development only.

Use SpiralQA371 for public APK checks. Target the emulator serial explicitly. Keep the private build on Shogun's phone. The owner build requires SW_OWNER=1 and the matching private key in the user's .spiral-warrior directory. Never clear app data to work around install failures.

## 4. Technical Reference (Crypto & Framing)

- **Cocos `.jsc` XXTEA Key**: `f86f2406-6ef3-45`
- **Data Tables (`.dat`) & `WorldConfig` AES-128-CBC** (Base64-encoded ciphertext):
  - Key (hex): `223a44839246f923991023006b9237c3`
  - IV (hex): `20a3d09480b8a680e65c62376a8760f2`
- **WS Packet Framing**:
  - Client & Server both exchange 6-byte header frames: `uint32BE(totalPacketBytes) + uint16BE(protoId) + protobufBytes`.
  - Player data sync blobs use raw `protoId` `1..8` before `ESC_Login` (`129`), and updated `PlayerDataProto` (`protoId = 1`) can be pushed before any RPC response (`ESC_*`) to refresh UI state immediately.

---

## 5. Earlier roadmap (partially implemented)

1. **Persistence**: Persist `playerState` (currencies, parts, lineups, gacha pity, shop limits) to a local JSON save file (e.g., `server/save_10001.json`) so progress survives server restarts.
2. **Shop UI & Merchant Verification**:
   - Finish live testing all `Shop` UI tabs (Mystery Boxes, Gold Packs, Repair Packs) and `Daily.ShopList` / `Merchant` (`shopType === 0`) generation + `E_INFO_OPR_UPDATE_SHOP_PAGE` (`22`) refresh.
   - Add local/simulated handlers for Diamond recharge or free currency top-up packages if desired for offline testing.
3. **Additional Battle & Progression Modes**:
   - **Adventure / Story PvE** (`ECS_ChapterOpr` `166`, `ECS_ChapterPVE` `168`, `ECS_MainPlotChapterRace` `257`): parse stage/chapter tables and spawn real stage opponent lineups + `SC_ChapterPVE` / first-clear rewards (`PlayerDataProto.PveInfo`, `ChapterBattleResult`, `ChapterReward`).
   - **Super Championship / Defense** (`Defense` lineup sync, bot/leaderboard opponent list, cup rewards).
   - **Survival Mode (Arena)** & **Tower of Trials**: implement match entry, round flow, and result settlement.
4. **Missions, Tasks & Events**:
   - Implement `ECS_TaskOpr` (`144`), `ECS_TaskExchangeOpr` (`146`), `ECS_OrderExchange` (`229` — e.g. Spiral Mart progress chest at `20/20`), and `ECS_LuckyCard` (`231`) so all claimable chests/events work.
5. **Minor Client Log Cleanup**:
   - Emulator logcat shows `MalformedURLException: no protocol: /CometService.GetEndpoint` immediately before the HTTP initialization failure. The client retries roughly every three seconds. Trace the missing service origin. Home still loads.
