/**
 * Local private server for Spiral Warrior (com.oversea.spinarena).
 * - HTTP Area / Login / Auth server on port 20000
 * - WebSocket Protobuf game server on port 20001
 * JSON saves for local play, PostgreSQL when DATABASE_URL is configured.
 */
const progression = require("./progression");
const resources = require("./resources");
const achievements = require("./achievements");
const shop = require("./shop");
const lottery = require("./lottery");
const championship = require("./championship");
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { PlayerDbDataProto, X3ComDef, Logic } = require("./proto");

const HTTP_PORT = Number(process.env.PORT || process.env.HTTP_PORT || 20000);
const SINGLE_PORT = process.env.SINGLE_PORT === "1" || (Boolean(process.env.PORT) && !process.env.WS_PORT);
const WS_PORT = SINGLE_PORT ? HTTP_PORT : Number(process.env.WS_PORT || 20001);
const UNLIMITED_CURRENCY = process.env.UNLIMITED_CURRENCY !== "0";
const EXPLICIT_SAVE_FILE = process.env.SAVE_FILE || "";
const store = process.env.DATABASE_URL ? require("./postgres").openStore(process.env.DATABASE_URL) : null;
if (store && (EXPLICIT_SAVE_FILE || process.env.RESET_SAVE === "1")) {
  throw Error("Database mode cannot use SAVE_FILE or RESET_SAVE");
}
if ((process.env.REQUIRE_DATABASE === "1" || process.env.RENDER === "true") && !store) {
  throw Error("Missing DATABASE_URL. Refusing to start with temporary saves.");
}
const SAVES_DIR = process.env.SAVES_DIR || path.join(__dirname, "saves");
const LEGACY_SAVE_PATH = path.join(__dirname, "save_10001.json");
const PUBLIC_HTTP_ORIGIN = (process.env.PUBLIC_HTTP_ORIGIN || "").replace(/\/+$/, "");
const PUBLIC_WS_URL = process.env.PUBLIC_WS_URL || "";

function loadTableJson(name) {
  const p = path.join(__dirname, "data", `${name}.json`);
  if (!fs.existsSync(p)) return { Keys: [], Items: [] };
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function loadTable(name) {
  return loadTableJson(name).Items || [];
}

function loadKeyedMap(name) {
  const data = loadTableJson(name);
  const m = new Map();
  const keys = data.Keys || [];
  const items = data.Items || [];
  for (let i = 0; i < items.length; i++) {
    m.set(keys[i] ?? i, items[i]);
  }
  return m;
}

const itemById = new Map(loadTable("Item").map((x) => [x.ItemId, x]));
const topPartById = new Map(loadTable("TopPartData").map((x) => [x.Id, x]));
const shopItems = loadTable("ShopItem");
const shopItemById = new Map(shopItems.map((x) => [x.Id, x]));
const lotteryById = new Map(loadTable("LuckyLottery").map((x) => [x.LotteryId, x]));
const chapterByKey = loadKeyedMap("ChapterData");
const chapterPveByProcess = new Map(loadTable("ChapterPVE").map((x) => [x.Process, x]));
const orderExchangeByType = new Map();
for (const row of loadTable("OrderExchange")) {
  if (!orderExchangeByType.has(row.Type)) orderExchangeByType.set(row.Type, []);
  orderExchangeByType.get(row.Type).push(row);
}
const taskById = new Map(loadTable("TaskData").map((x) => [x.TaskID, x]));
const taskExchangeByKey = loadKeyedMap("TaskExchange");
// Saves use individual exchange IDs. The client indexes an int64 bitset by
// ExchangeIdx and tests groupIdx within that set, including bits above 31.
function exchangeFlags(claims) {
  const flags = new Map();
  for (const [id, claimed] of claims) {
    const row = taskExchangeByKey.get(id);
    if (!claimed || !row) continue;
    const group = row.ExchangeIdx;
    flags.set(group, (flags.get(group) || 0n) | (1n << BigInt(row.groupIdx)));
  }
  return Array.from(flags, ([idx, bits]) => ({ idx, val: Number(bits) }));
}
const rogueChapters = loadTable("RogueLikeChapter");
const rogueEventById = new Map(loadTable("RogueLike").map((x) => [x.EventID, x]));
const rogueExportByKey = new Map(loadTable("RogueLikeExport").map((x) => [x.ExporotKey, x]));
const rogueExploreTasksByChapter = new Map();
for (const t of loadTable("RogueLikeTask")) {
  if (t.TaskType !== 2) continue;
  if (!rogueExploreTasksByChapter.has(t.BelongChapter)) rogueExploreTasksByChapter.set(t.BelongChapter, []);
  rogueExploreTasksByChapter.get(t.BelongChapter).push(t);
}
const ROGUE_EVENT_TYPE_NAME = {
  1: "Lv1BattleEvent",
  2: "Lv2BattleEvent",
  3: "Lv3BattleEvent",
  4: "Lv4BattleEvent",
  5: "FinalBossEvent",
  6: "TalkEvent",
  7: "SelectEvent",
  8: "RewardEvent",
  9: "ShoppingEvent",
};
const luckyCards = loadTable("LuckyCard");
// Both pools use static data. Build them once instead of scanning every match.
const robots = loadTable("Robot").filter(robot => robot.toytop1?.partArray?.length === 3);
const survivalRewards = new Map();
const championshipRewards = [];
const championshipBoxes = loadTable("BoxGetProcess");
for (const row of loadTable("RaceReward")) {
  if (row.RaceType === Logic.E_RaceType.CHAMPION_RACE) championshipRewards.push(row);
  if (row.RaceType !== Logic.E_RaceType.MPO_RACE) continue;
  if (!survivalRewards.has(row.RewardLevel)) survivalRewards.set(row.RewardLevel, []);
  survivalRewards.get(row.RewardLevel).push(row);
}
// The client indexes ToyTopList by part ID. A repeated ID erases a part
// from an earlier slot and crashes dealPartKernAndTalent during scene load.
const survivalRobots = robots.filter(robot => {
  const seen = new Set();
  return [robot.toytop1, robot.toytop2, robot.toytop3].every(top => {
    if (top?.partArray?.length !== 3) return false;
    const slots = top.partArray.map(({id}) => {
      if (seen.has(id)) return -1;
      seen.add(id);
      return topPartById.get(id)?.location;
    });
    return slots.sort().join(",") === "0,1,2";
  });
});
const chanceByBox = new Map();
for (const row of loadTable("Chance")) {
  if (!chanceByBox.has(row.BoxID)) chanceByBox.set(row.BoxID, []);
  chanceByBox.get(row.BoxID).push(row);
}

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

const secureLogin = !!store && !(process.env.LOCAL_TEST_LOGIN === "1" &&
  !process.env.RENDER && ["localhost","127.0.0.1"].includes(new URL(process.env.DATABASE_URL).hostname));
const signingKey = crypto.randomBytes(32);
const ownerHash = fs.readFileSync(path.join(__dirname, "owner.sha256"),"utf8").trim();
function deviceHash(req) {
  const key = req.headers["x-spiral-key"];
  return typeof key === "string" && /^[a-f0-9]{64}$/.test(key)
    ? crypto.createHash("sha256").update(key).digest("hex") : null;
}
function deny(res) {
  res.writeHead(200, {"Content-Type":"application/json","Cache-Control":"no-store"});
  res.end(JSON.stringify({code:"account_unavailable"}));
}
function makeJwt(payloadObj) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify(payloadObj));
  const sig = b64url(crypto.createHmac("sha256", signingKey).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}

function parseJwtPlayerId(token, socket) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return secureLogin ? null : 10001;
    const expected = crypto.createHmac("sha256", signingKey).update(parts[0]+"."+parts[1]).digest();
    const signature = Buffer.from(parts[2],"base64url");
    if (signature.length !== expected.length || !crypto.timingSafeEqual(signature,expected)) return null;
    const json = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    if (socket) socket.loginVersion = json.loginVersion ?? 0;
    return json.exp > Date.now()/1000 && Number.isSafeInteger(json.playerid) ? json.playerid : null;
  } catch {
    return secureLogin ? null : 10001;
  }
}

function createDefaultPlayerState(id = progression.OWNER_ID) {
  return progression.starter({
    id,
    nickName: "SpiralPlayer",
    level: 5,
    diamond: 9999,
    gold: 50000,
    mobility: 100,
    exp: 0,
    mainToytop: 1,
    guideStep: process.env.ENABLE_GUIDE === "1" ? 0 : 7,
    topParts: new Map([2001, 2004, 2007, 2010, 2013, 2016, 2019, 2022, 2025, 2028].map((id) => [id, { Level: 5, Piece: 20 }])),
    midParts: new Map([2002, 2005, 2008, 2011, 2014, 2017, 2020, 2023, 2026, 2029].map((id) => [id, { Level: 5, Piece: 20 }])),
    botParts: new Map([2003, 2006, 2009, 2012, 2015, 2018, 2021, 2024, 2027, 2030].map((id) => [id, { Level: 5, Piece: 20 }])),
    defaultItems: new Map([[5000, 30]]), // 30 Mystery Box Tickets (5000)
    currency: new Map([
      [1129656369, 500], // Adventure/Rogue coin
      [1129656370, 500], // Club coin
      [1227895093, 500], // TimePlay coin
      [1227895094, 500], // Arena coin
      [1244672816, 500], // Secret Area coin
    ]),
    mobilityLastTime: Math.floor(Date.now() / 1000),
    rogueKeyNum: 5,
    rogueForgeTime: Math.floor(Date.now() / 1000) - 1514764800,
    rogueDailyBuyKeyTimes: 0,
    exchangeKeyByADTimes: 0,
    secretAreaKey: 3,
    rogueMap: { Version: 0, ChapterId: 0, ChapterLevel: 0, RandomSeed: 0, MapId: 0, Nodes: [], PlayerStatus: { ToyTops: [] } },
    rogueEnterMapNum: 0,
    rogueLevelProcess: new Map(),
    rogueExploreDone: new Set(),
    rogueExploreProg: new Map(),
    raceHistory: new Map([
      [1, { Win: 0, Lose: 0, Tied: 0, StreakWinning: 0, MaxStreakWinning: 0, RaceScore: 1000, BigWin: 0, MaxScore: 1000, LeagueIndex: 1 }],
      [2, { Win: 0, Lose: 0, Tied: 0, StreakWinning: 0, MaxStreakWinning: 0, RaceScore: 1000, BigWin: 0, MaxScore: 1000, LeagueIndex: 1 }],
      [5, { Win: 0, Lose: 0, Tied: 0, StreakWinning: 0, MaxStreakWinning: 0, RaceScore: 1, BigWin: 0, MaxScore: 1, LeagueIndex: 1, JoinIndex: 1, Vouchers: 10 }],
    ]),
    buildings: new Map([
      [1, { Level: 1, BlessPart: 2001 }],
      [2, { Level: 1, BlessPart: 2004 }],
    ]),
    buildingLastCalcTime: Math.floor(Date.now() / 1000) - 3600,
    limitEvents: new Map(), // LimitType -> Map(GoodsID -> count)
    lotteries: new Map(), // lotteryId -> { Allowance: 0, rarityTimes: Map(rarity -> count) }
    costRecord: new Map(), // costItemId -> totalSpent
    orderExchange: new Map(), // type -> claimedCount
    shopPageRefreshTimes: new Map(), // pageIdx -> count
    dailyShop: null,
    chapterBattleResult: new Map(), // chapterKey -> stars
    chapterReward: new Map(), // chapterKey -> 1
    pveProcess: 0,
    pveLastCalcTime: Math.floor(Date.now() / 1000) - 3600,
    pveDailySmashTimes: 0,
    claimedTasks: new Map(),
    claimedExchanges: new Map(),
    dailyRewardDays: new Map(),
    lineups: new Map([
      [
        1,
        {
          ToyTops: [
            { idx: 1, val: { Top: 2001, Mid: 2002, Bot: 2003 } },
            { idx: 2, val: { Top: 2004, Mid: 2005, Bot: 2006 } },
            { idx: 3, val: { Top: 2028, Mid: 2029, Bot: 2030 } },
          ],
          MainTop: 1,
          Status: 3, // Main(1) | Defense(2)
          Name: "Team A",
          Emitter: 1396846640,
        },
      ],
    ]),
    nextRaceId: 1000,
  });
}

function syncWallet(st) {
  st.currency.set(1227894833, st.gold);
  st.currency.set(1227894834, st.diamond);
}

function serializePlayerState(st) {
  syncWallet(st);
  return {
    id: st.id,
    nickName: st.nickName,
    level: st.level,
    profile: st.profile || {},
    emitterStars: st.emitterStars || {},
    kerns: st.kerns || [],
    taskProgress: Array.from(st.taskProgress || []),
    earnedItems: Array.from(st.earnedItems || []),
    diamond: st.diamond,
    gold: st.gold,
    mobility: st.mobility,
    exp: st.exp,
    mainToytop: st.mainToytop,
    guideStep: st.guideStep || 0,
    topParts: Array.from(st.topParts.entries()),
    midParts: Array.from(st.midParts.entries()),
    botParts: Array.from(st.botParts.entries()),
    defaultItems: Array.from(st.defaultItems.entries()),
    currency: Array.from(st.currency.entries()),
    limitEvents: Array.from(st.limitEvents.entries()).map(([k, m]) => [k, Array.from(m.entries())]),
    lotteries: Array.from(st.lotteries.entries()).map(([k, v]) => [
      k,
      { Allowance: v.Allowance || 0, rarityTimes: Array.from(v.rarityTimes.entries()) },
    ]),
    costRecord: Array.from(st.costRecord.entries()),
    mobilityLastTime: st.mobilityLastTime || Math.floor(Date.now() / 1000),
    rogueKeyNum: st.rogueKeyNum ?? 5,
    rogueForgeTime: st.rogueForgeTime ?? 0,
    rogueDailyBuyKeyTimes: st.rogueDailyBuyKeyTimes ?? 0,
    exchangeKeyByADTimes: st.exchangeKeyByADTimes ?? 0,
    secretAreaKey: st.secretAreaKey ?? 3,
    rogueMap: st.rogueMap || { Version: 0, ChapterId: 0, ChapterLevel: 0, RandomSeed: 0, MapId: 0, Nodes: [], PlayerStatus: { ToyTops: [] } },
    rogueEnterMapNum: st.rogueEnterMapNum || 0,
    lastAdventureVersion: st.lastAdventureVersion || st.rogueMap?.Version || 0,
    rogueLevelProcess: Array.from((st.rogueLevelProcess || new Map()).entries()),
    rogueExploreDone: Array.from(st.rogueExploreDone || []),
    rogueExploreProg: Array.from((st.rogueExploreProg || new Map()).entries()),
    raceHistory: Array.from((st.raceHistory || new Map()).entries()),
    buildings: Array.from((st.buildings || new Map()).entries()),
    buildingLastCalcTime: st.buildingLastCalcTime || Math.floor(Date.now() / 1000),
    orderExchange: Array.from(st.orderExchange.entries()),
    shopPageRefreshTimes: Array.from(st.shopPageRefreshTimes.entries()),
    dailyShop: st.dailyShop,
    chapterBattleResult: Array.from(st.chapterBattleResult.entries()),
    chapterReward: Array.from(st.chapterReward.entries()),
    pveProcess: st.pveProcess || 0,
    pveLastCalcTime: st.pveLastCalcTime || 0,
    pveDailySmashTimes: st.pveDailySmashTimes || 0,
    claimedTasks: Array.from(st.claimedTasks.entries()),
    claimedExchanges: Array.from(st.claimedExchanges.entries()),
    dailyRewardDays: Array.from(st.dailyRewardDays.entries()),
    lineups: Array.from(st.lineups.entries()),
    nextRaceId: st.nextRaceId,
    survival: st.survival,
  };
}

function deserializePlayerState(raw) {
  const def = createDefaultPlayerState(raw.id);
  restoreAdventureModules(raw.rogueMap);
  return {
    id: raw.id ?? def.id,
    nickName: raw.nickName ?? def.nickName,
    level: raw.level ?? def.level,
    profile: raw.profile || {},
    emitterStars: raw.emitterStars || {},
    kerns: raw.kerns || [],
    taskProgress: new Map(raw.taskProgress || []),
    earnedItems: new Map(raw.earnedItems || []),
    diamond: raw.diamond ?? def.diamond,
    gold: raw.gold ?? def.gold,
    mobility: raw.mobility ?? def.mobility,
    exp: raw.exp ?? def.exp,
    mainToytop: raw.mainToytop ?? def.mainToytop,
    guideStep: raw.id !== progression.OWNER_ID || process.env.ENABLE_GUIDE === "1" ? (raw.guideStep ?? 0) : ((raw.guideStep ?? 0) | 7),
    topParts: new Map(raw.topParts || def.topParts),
    midParts: new Map(raw.midParts || def.midParts),
    botParts: new Map(raw.botParts || def.botParts),
    defaultItems: new Map(raw.defaultItems || def.defaultItems),
    currency: new Map(raw.currency || []),
    limitEvents: new Map((raw.limitEvents || []).map(([k, entries]) => [k, new Map(entries)])),
    lotteries: new Map(
      (raw.lotteries || []).map(([k, v]) => [
        k,
        { Allowance: v.Allowance || 0, rarityTimes: new Map(v.rarityTimes || []) },
      ])
    ),
    costRecord: new Map(raw.costRecord || []),
    mobilityLastTime: raw.mobilityLastTime ?? Math.floor(Date.now() / 1000),
    rogueKeyNum: raw.rogueKeyNum ?? 5,
    rogueForgeTime: raw.rogueForgeTime ?? (Math.floor(Date.now() / 1000) - 1514764800),
    rogueDailyBuyKeyTimes: raw.rogueDailyBuyKeyTimes ?? 0,
    exchangeKeyByADTimes: raw.exchangeKeyByADTimes ?? 0,
    secretAreaKey: raw.secretAreaKey ?? 3,
    rogueMap: raw.rogueMap || { Version: 0, ChapterId: 0, ChapterLevel: 0, RandomSeed: 0, MapId: 0, Nodes: [], PlayerStatus: { ToyTops: [] } },
    rogueEnterMapNum: raw.rogueEnterMapNum ?? 0,
    lastAdventureVersion: raw.lastAdventureVersion ?? raw.rogueMap?.Version ?? 0,
    rogueLevelProcess: new Map(raw.rogueLevelProcess || []),
    rogueExploreDone: new Set(raw.rogueExploreDone || []),
    rogueExploreProg: new Map(raw.rogueExploreProg || []),
    raceHistory: (() => {
      const m = new Map(raw.raceHistory || def.raceHistory);
      const ch = m.get(5) || { Win: 0, Lose: 0, Tied: 0, StreakWinning: 0, MaxStreakWinning: 0, RaceScore: 1, BigWin: 0, MaxScore: 1, LeagueIndex: 1 };
      if (!ch.RaceScore || ch.RaceScore > 31) ch.RaceScore = 1;
      if (!ch.JoinIndex) ch.JoinIndex = 1;
      ch.Vouchers ??= 10;
      m.set(5, ch);
      return m;
    })(),
    buildings: new Map(raw.buildings || def.buildings),
    buildingLastCalcTime: raw.buildingLastCalcTime ?? (Math.floor(Date.now() / 1000) - 3600),
    orderExchange: new Map(raw.orderExchange || []),
    shopPageRefreshTimes: new Map(raw.shopPageRefreshTimes || []),
    dailyShop: raw.dailyShop || null,
    chapterBattleResult: new Map(raw.chapterBattleResult || []),
    chapterReward: new Map(raw.chapterReward || []),
    pveProcess: raw.pveProcess ?? 0,
    pveLastCalcTime: raw.pveLastCalcTime ?? (Math.floor(Date.now() / 1000) - 3600),
    pveDailySmashTimes: raw.pveDailySmashTimes ?? 0,
    claimedTasks: new Map(raw.claimedTasks || []),
    claimedExchanges: new Map(raw.claimedExchanges || []),
    dailyRewardDays: new Map(raw.dailyRewardDays || []),
    lineups: new Map(raw.lineups || def.lineups),
    nextRaceId: raw.nextRaceId ?? def.nextRaceId,
    survival: raw.survival,
  };
}

function getSavePath(playerId = 10001) {
  if (EXPLICIT_SAVE_FILE) return EXPLICIT_SAVE_FILE;
  if (!fs.existsSync(SAVES_DIR)) fs.mkdirSync(SAVES_DIR, { recursive: true });
  return path.join(SAVES_DIR, `player_${playerId}.json`);
}

function resolveAccountPlayerId(accountName) {
  if (EXPLICIT_SAVE_FILE) return 10001;
  if (!fs.existsSync(SAVES_DIR)) fs.mkdirSync(SAVES_DIR, { recursive: true });
  const accPath = path.join(SAVES_DIR, "accounts.json");
  let map = { shogun: 10001, spiralplayer: 10001, player1: 10001 };
  if (fs.existsSync(accPath)) {
    map = JSON.parse(fs.readFileSync(accPath, "utf8"));
    if (!map || typeof map !== "object" || Array.isArray(map) ||
      !Object.values(map).every(id => Number.isSafeInteger(id) && id > 0)) {
      throw new Error("Invalid account index");
    }
  }
  map = Object.assign(Object.create(null), map);
  const key = String(accountName || "player1").trim().toLowerCase() || "player1";
  if (!map[key]) {
    const maxId = Object.values(map).reduce((m, v) => Math.max(m, v), 10001);
    const nextPath = getSavePath(maxId + 1);
    if (["", ".bak", ".tmp", ".bak.tmp"].some(suffix => fs.existsSync(nextPath + suffix))) {
      throw new Error("Unindexed player save. Restore the account index before registering players.");
    }
    map[key] = maxId + 1;
    fs.writeFileSync(accPath + ".tmp", JSON.stringify(map, null, 2), "utf8");
    fs.renameSync(accPath + ".tmp", accPath);
    console.log(`[AUTH] Registered new account "${key}" -> playerId=${map[key]}`);
  }
  return map[key];
}

const playersById = new Map();
const socketToPlayerId = new WeakMap();
const pvpQueue = new Map(); // raceType -> [{ socket, playerId }]
const activePvpMatches = new Map(); // socket -> { opponentSocket, raceType, chair }

function savePlayerState(target = playerState) {
  progression.refill(target);
  if (target === playerState) {
    const before = target.level;
    progression.updateLevel(target,grantItem);
    if (before !== target.level && target.dailyShop) shop.unlock(target);
  }
  if (store) {
    if (!batch || batch.id !== target.id) throw Error("Unexpected player write");
    batch.dirty = true;
    return;
  }
  const sp = getSavePath(target.id);
  const tmp = `${sp}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(serializePlayerState(target), null, 2), "utf8");
  if (fs.existsSync(sp)) {
    fs.copyFileSync(sp, sp + ".bak.tmp");
    fs.renameSync(sp + ".bak.tmp", sp + ".bak");
  }
  fs.renameSync(tmp, sp);
}

function loadPlayerState(playerId = 10001) {
  const sp = getSavePath(playerId);
  const candidates = [sp, sp + ".tmp", sp + ".bak", sp + ".bak.tmp"];
  if (!EXPLICIT_SAVE_FILE && playerId === 10001 && !candidates.some(file => fs.existsSync(file)) && fs.existsSync(LEGACY_SAVE_PATH)) {
    fs.copyFileSync(LEGACY_SAVE_PATH, sp);
    console.log(`[SAVE] Migrated ${LEGACY_SAVE_PATH} -> ${sp}`);
  }
  if (process.env.RESET_SAVE === "1") {
    for (const file of candidates) if (fs.existsSync(file)) fs.unlinkSync(file);
    console.log(`[SAVE] Reset existing save at ${sp}`);
  }
  const available = candidates.filter(file => fs.existsSync(file));
  for (const file of available) {
    const bytes = fs.readFileSync(file);
    let state;
    try {
      const raw = JSON.parse(bytes.toString("utf8"));
      if (raw?.id !== playerId || !Array.isArray(raw.topParts)) throw new Error("Unexpected player or save format");
      state = deserializePlayerState(raw);
    } catch (err) {
      console.warn(`[SAVE] Invalid snapshot ${file}:`, err.message);
      continue;
    }
    if (file !== sp) {
      if (fs.existsSync(sp)) fs.copyFileSync(sp, sp + ".invalid-" + Date.now(), fs.constants.COPYFILE_EXCL);
      fs.writeFileSync(sp + ".restore", bytes);
      fs.renameSync(sp + ".restore", sp);
      console.warn(`[SAVE] Recovered player ${playerId} from ${file}`);
    }
    return state;
  }
  if (available.length) throw new Error(`No valid save for player ${playerId}. Preserving existing files for recovery.`);
  const fresh = createDefaultPlayerState(playerId);
  console.log(`[SAVE] Created fresh player state id=${playerId} (guideStep=${fresh.guideStep})`);
  savePlayerState(fresh);
  return fresh;
}

function getPlayerState(playerId = 10001) {
  if (!playersById.has(playerId)) {
    if (store) throw Error("Player not loaded");
    playersById.set(playerId, loadPlayerState(playerId));
  }
  return playersById.get(playerId);
}

let playerState = null;
if (!store && require.main === module) playerState = getPlayerState(10001);
const revisions = new Map();
let batch = null;
let pending = Promise.resolve();
function enqueue(work) {
  const result = pending.then(work);
  pending = result.catch(() => {});
  return result;
}

async function loadCheckpoint(id) {
  const {state,revision} = await store.load(id);
  if (revisions.get(id) !== revision) {
    playersById.set(id,deserializePlayerState(state));
    revisions.set(id,revision);
  }
}

// Game handlers mutate a shared current player synchronously. Serialize requests
// and hold their replies until the resulting checkpoint has committed.
async function withCheckpoint(id, work) {
  const current = {id, dirty:false, replies:[]};
  try {
    batch = current;
    try { work(); } finally { batch = null; }
    if (current.dirty) {
      const state = serializePlayerState(getPlayerState(id));
      revisions.set(id,await store.checkpoint(state,revisions.get(id)));
    }
    for (const [socket,frame] of current.replies) socket.write(frame);
  } catch (err) {
    playersById.delete(id);
    revisions.delete(id);
    throw err;
  }
}

function dispatchPacket(socket, packet) {
  if (!store) return handleGamePacket(socket,packet);
  enqueue(async () => {
    if (packet.length < 6) return;
    let id = socketToPlayerId.get(socket);
    if (packet.readUInt16BE(4) === Logic.ERequestTypes.ECS_LoginNode) {
      id = parseJwtPlayerId(Logic.CS_LoginNode.decode(packet.subarray(6)).logicToken, socket);
      if (!id) throw Error("Invalid login");
      await loadCheckpoint(id);
    }
    if (!playersById.has(id)) throw Error("Login required");
    if (secureLogin && socket.loginVersion !== (playersById.get(id).profile?.loginVersion ?? 0))
      throw Error("Device changed");
    await withCheckpoint(id,()=>handleGamePacket(socket,packet));
  }).catch(err => {
    console.error("[DB] Packet rejected",err.code || err.name);
    socket.destroy();
  });
}

function getPartMapForId(id) {
  const tp = topPartById.get(id);
  const loc = tp ? tp.location : itemById.get(id)?.itemType;
  if (loc === 0) return playerState.topParts;
  if (loc === 1) return playerState.midParts;
  if (loc === 2) return playerState.botParts;
  return null;
}

function pickWeightedRow(rows) {
  const total = rows.reduce((s, r) => s + Math.max(1, r.Pvalue || 1), 0);
  let roll = Math.random() * total;
  for (const r of rows) {
    roll -= Math.max(1, r.Pvalue || 1);
    if (roll <= 0) return r;
  }
  return rows[rows.length - 1];
}

function competitionQuantity(row,level) {
  const tier = Math.min(7,Math.max(1,Math.ceil(level/5)));
  return row["NumRank"+tier] || row.reward.Num || 1;
}

function openBoxLeaves(boxId, depth = 0, leagueLevel) {
  const source = chanceByBox.get(boxId);
  const rows = leagueLevel == null ? source : source?.filter(row=>row.Level<=leagueLevel);
  if (!rows || !rows.length || depth > 5) return [];
  const chosen = pickWeightedRow(rows);
  if (!chosen || !chosen.reward) return [];
  const rw = chosen.reward;
  const count = leagueLevel == null ? rw.Num || 1 : competitionQuantity(chosen,leagueLevel);
  const meta = itemById.get(rw.ID);
  if (meta && meta.itemType === 5 && chanceByBox.has(rw.ID)) {
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push(...openBoxLeaves(rw.ID, depth + 1, leagueLevel));
    }
    return out;
  }
  return [{ ID: rw.ID, Num: count }];
}

function recordGoldSpent(cost) {
  if (cost <= 0) return;
  achievements.add(playerState,"spent",cost);
  progression.progress(playerState,20,cost);
}

function grantItem(id, num) {
  if (!id || !num) return;
  // Track actual grants independently of the free-play refill.
  const earned = playerState.earnedItems ??= new Map();
  earned.set(id,(earned.get(id) || 0) + num);
  const meta = itemById.get(id);
  if (id === 1227894833 || meta?.itemType === 3) {
    playerState.gold += num;
    return;
  }
  if (id === 1227894834 || meta?.itemType === 4) {
    playerState.diamond += num;
    return;
  }
  const partMap = getPartMapForId(id);
  if (partMap) {
    progression.progress(playerState,16,num);
    const cur = partMap.get(id);
    if (cur) {
      cur.Piece += num;
    } else {
      partMap.set(id, { Level: progression.partStart(id), Piece: Math.max(0, num - 1) });
    }
    return;
  }
  if (id === 1227894837) {
    playerState.exp += num;
    return;
  }
  if (meta?.itemType === 24) {
    playerState.rogueKeyNum = (playerState.rogueKeyNum || 0) + num;
    return;
  }
  if (meta?.itemType === 30) {
    playerState.secretAreaKey = (playerState.secretAreaKey || 0) + num;
    return;
  }
  if (meta?.itemType === 25) {
    playerState.currency.set(id, (playerState.currency.get(id) || 0) + num);
    return;
  }
  playerState.defaultItems.set(id, (playerState.defaultItems.get(id) || 0) + num);
}

function recoverEnergyAndKeys() {
  const now = Math.floor(Date.now() / 1000);
  const now2018 = now - 1514764800;
  // Mobility: +1 every 300s up to 100
  const maxMob = 100;
  if ((playerState.mobility || 0) < maxMob) {
    const elapsedMob = Math.max(0, now - (playerState.mobilityLastTime || now));
    const gained = Math.floor(elapsedMob / 300);
    if (gained > 0) {
      playerState.mobility = Math.min(maxMob, (playerState.mobility || 0) + gained);
      playerState.mobilityLastTime = playerState.mobility >= maxMob ? now : (playerState.mobilityLastTime || now) + gained * 300;
    }
  } else {
    playerState.mobilityLastTime = now;
  }

  // Adventure Keys: +1 every 18000s (5h) up to 5
  const maxKeys = 5;
  if ((playerState.rogueKeyNum || 0) < maxKeys) {
    const elapsedKey = Math.max(0, now2018 - (playerState.rogueForgeTime || now2018));
    const gainedKeys = Math.floor(elapsedKey / 18000);
    if (gainedKeys > 0) {
      playerState.rogueKeyNum = Math.min(maxKeys, (playerState.rogueKeyNum || 0) + gainedKeys);
      playerState.rogueForgeTime = playerState.rogueKeyNum >= maxKeys ? now2018 : (playerState.rogueForgeTime || now2018) + gainedKeys * 18000;
    }
  } else {
    playerState.rogueForgeTime = now2018;
  }
}

// The three Store chests contain independent groups, including repeated pools.
// Keep single-draw lottery boxes on their original path.
const storePartChests = new Set([1228026163,1228026164,1228026165]);

function rewardBoxDrops(id,level) {
  return storePartChests.has(id) ? selectCompetitionItems(id,level) : openBoxLeaves(id);
}

function grantRewardsList(rewards, multiplier = 1) {
  const directInfos = [];
  const boxList = [];
  for (const rw of rewards || []) {
    const rewardId = rw.ID || rw.itemId;
    const wrapper = itemById.get(rewardId);
    const contents = wrapper?.itemType === 15 ? wrapper.WrapperItem : null;
    const id = contents?.ID ?? rewardId;
    const num = (rw.Num || rw.num || 1) * multiplier * (contents?.Num ?? 1);
    if (!id || num <= 0) continue;
    const meta = itemById.get(id);
    if (meta && meta.itemType === 5 && chanceByBox.has(id)) {
      for (let k = 0; k < num; k++) {
        const leaves = rewardBoxDrops(id,playerState.raceHistory.get(5)?.RaceScore ?? 1);
        for (const lf of leaves) grantItem(lf.ID, lf.Num);
        boxList.push({ BoxId: id, ItemInfos: leaves });
      }
    } else {
      grantItem(id, num);
      directInfos.push({ ID: id, Num: num });
    }
  }
  return { directInfos, boxList };
}

if (!store && playerState && !playerState.dailyShop?.items?.length) {
  shop.generate(playerState);
  savePlayerState();
}

function encodeAllStaticShop() {
  const byPage = new Map();
  for (const s of shopItems) {
    if (s.shopType !== 2 || !s.goodsStatus) continue;
    if (!byPage.has(s.pageIdx)) byPage.set(s.pageIdx, []);
    byPage.get(s.pageIdx).push({
      idx: s.idxInPage,
      val: shop.toShopItemProto(s),
    });
  }
  return PlayerDbDataProto.AllStaticShopProto.encode({
    StaticShop: Array.from(byPage.entries()).map(([idx, ItemList]) => ({
      idx,
      val: { ItemList },
    })),
  }).finish();
}

function encodeCurrentPlayerData(removedBox) {
  recoverEnergyAndKeys();
  progression.refill(playerState);
  syncWallet(playerState);
  const now = Math.floor(Date.now() / 1000);
  const view = resources.display(playerState);
  return PlayerDbDataProto.PlayerDataProto.encode({
    BaseInfo: {
      SaveBoxList: [
        ...(playerState.profile?.championBoxes || []),
        ...(removedBox === undefined ? [] : [{idx:removedBox}]),
      ],
      Id: playerState.id,
      NickName: playerState.nickName,
      Level: playerState.level,
      Diamond: view.diamond,
      Gold: view.gold,
      Mobility: view.mobility,
      Exp: playerState.exp,
      MainToytop: playerState.mainToytop,
      TopPartList: view.parts(playerState.topParts),
      MidPartList: view.parts(playerState.midParts),
      BotPartList: view.parts(playerState.botParts),
      ...progression.inventory(playerState),
      Currency: view.currency,
      HeadIcon: playerState.profile?.HeadIcon,
      HeadFrame: playerState.profile?.HeadFrame,
      BubbleFrame: playerState.profile?.BubbleFrame,
      PlayerCard: playerState.profile?.PlayerCard,
      CurScene: playerState.profile?.CurScene,
      Language: playerState.profile?.Language,
      Power: playerState.profile?.Power,
      Lineups: Array.from(playerState.lineups.entries()).map(([idx, val]) => ({ idx, val })),
      LastLoginTime: playerState.profile?.lastLogin || now,
      RegisterTime: playerState.profile?.registered || now,
      ClientType: 1,
      TaskExchangeRet: exchangeFlags(playerState.claimedExchanges),
    },
    Achievement: achievements.snapshot(playerState),
    DBTaskLists: progression.taskLists(playerState),
    Daily: {
      LastUpdateTimestamp: now,
      LoginDays: playerState.profile?.loginDays || 1,
      ContinueLoginDays: playerState.profile?.loginStreak || 1,
      PlayGameTimes: playerState.profile?.dailyGames || 0,
      ObtainItemNum: [{idx:1227894833,val:progression.raceGold(playerState).earned}],
      ExchangeKeyByADTimes: playerState.exchangeKeyByADTimes || 0,
      ShopPageRefreshTimes: Array.from(playerState.shopPageRefreshTimes.entries()).map(([idx, val]) => ({ idx, val })),
    },
    RogueLikeItem: {
      KeyNum: view.keys,
      // Saves count from 2018-01-01 UTC. The client's getRealTime starts at UTC+8.
      ForgeTime: playerState.rogueForgeTime ? playerState.rogueForgeTime + 8 * 3600 : 0,
      DailyHasBuyTimes: playerState.rogueDailyBuyKeyTimes ?? 0,
    },
    RaceHistory: Array.from((playerState.raceHistory || new Map()).entries()).map(([idx, val]) => ({ idx, val })),
    Building: {
      LastCalcTime: playerState.buildingLastCalcTime || now,
      Gold: 500,
      Buildings: Array.from((playerState.buildings || new Map()).entries()).map(([idx, val]) => ({ idx, val })),
    },
    LimitEvents: Array.from(playerState.limitEvents.entries()).map(([idx, m]) => ({
      idx,
      val: {
        ShopItemTimes: Array.from(m.entries()).map(([gid, cnt]) => ({ idx: gid, val: cnt })),
      },
    })),
    LotteryInfo: {
      Lotteries: Array.from(playerState.lotteries.entries()).map(([idx, st]) => ({
        idx,
        val: {
          Allowance: st.Allowance || 0,
          RarityTimes: Array.from(st.rarityTimes.entries()).map(([r, c]) => ({ idx: r, val: c })),
        },
      })),
      CostRecord: Array.from(playerState.costRecord.entries()).map(([idx, val]) => ({ idx, val })),
    },
    OrderExchange: Array.from(playerState.orderExchange.entries()).map(([idx, val]) => ({ idx, val })),
    ChapterBattleResult: Array.from(playerState.chapterBattleResult.entries()).map(([idx, val]) => ({ idx, val })),
    ChapterReward: Array.from(playerState.chapterReward.entries()).map(([idx, val]) => ({ idx, val })),
    PveInfo: {
      Process: playerState.pveProcess || 0,
      LastCalcTime: playerState.pveLastCalcTime || now,
      Gold: Math.max(100, (playerState.pveProcess + 1) * 200),
      PartRewards: [{ idx: 2001, val: 2 }],
      FreeRewardTimes: 3,
      MaxCanCalcTime: 86400,
      DailyHasSmashTimes: playerState.pveDailySmashTimes || 0,
    },
    GuideStep: playerState.guideStep || 0,
    ServicePlayerStatus: 0,
  }).finish();
}

function getMainLineup() {
  for (const [, lu] of playerState.lineups) {
    if (lu.Status & 1) return lu;
  }
  return playerState.lineups.get(1);
}

function buildStageOpponentParts(stage) {
  const out = [];
  if (!stage) return [
    { idx: 2004, val: { Level: 5, PartAs: 1 } },
    { idx: 2005, val: { Level: 5, PartAs: 1 } },
    { idx: 2006, val: { Level: 5, PartAs: 1 } },
  ];
  const slots = [
    [stage.toyTop1, stage.toy1Level || 1],
    [stage.toyTop2, stage.toy2Level || 1],
    [stage.toyTop3, stage.toy3Level || 1],
  ];
  slots.forEach(([top, lv], i) => {
    if (!top) return;
    const slot = i + 1;
    for (const pid of [top.Top, top.Mid, top.Bot]) {
      if (pid) out.push({ idx: pid, val: { Level: lv, PartAs: slot } });
    }
  });
  return out;
}

const BOT_NAMES = ["Blaze", "Vortex", "Kuro", "Nova", "Zephyr", "Aegis", "Riptide", "Titan", "Valkyrie", "Draco"];

function pickRobotOpponent(raceType, targetLevel = 5) {
  const pool = raceType === Logic.E_RaceType.MPO_RACE
    ? survivalRobots : robots;
  const chosen = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  const lv = Math.max(1, targetLevel);
  const parts = [];
  if (chosen) {
    [chosen.toytop1, chosen.toytop2, chosen.toytop3].forEach((top, i) => {
      if (!top?.partArray) return;
      const slot = i + 1;
      for (const p of top.partArray) {
        if (p?.id) parts.push({ idx: p.id, val: { Level: Math.max(1, p.level || lv), PartAs: slot } });
      }
    });
  }
  if (!parts.length) {
    parts.push({ idx: 2004, val: { Level: lv, PartAs: 1 } }, { idx: 2005, val: { Level: lv, PartAs: 1 } }, { idx: 2006, val: { Level: lv, PartAs: 1 } });
  }
  const name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)] + " Bot";
  return {
    id: chosen?.Id || 20001,
    name,
    level: lv,
    emitter: chosen?.emitterId || 1396846640,
    parts,
  };
}

function buildPlayerRaceEntry(st, chairIdx) {
  const mainLu = (() => {
    for (const [, lu] of st.lineups) if (lu.Status & 1) return lu;
    return st.lineups.get(1);
  })();
  const toyTopList = [];
  (mainLu?.ToyTops || []).forEach((entry, i) => {
    const slot = i + 1;
    for (const pid of [entry.val?.Top, entry.val?.Mid, entry.val?.Bot]) {
      if (!pid) continue;
      const pInfo = st.topParts.get(pid) || st.midParts.get(pid) || st.botParts.get(pid) || { Level: 5 };
      toyTopList.push({ idx: pid, val: { Level: pInfo.Level, PartAs: slot } });
    }
  });
  return {
    idx: chairIdx,
    val: {
      Id: st.id,
      NickName: st.nickName,
      Level: st.level,
      Score: 1000,
      MainTop: mainLu?.MainTop || 1,
      Emitter: mainLu?.Emitter || 1396846640,
      EmitterStar: st.emitterStars?.[mainLu?.Emitter || 1396846640] || 1,
      BattleScene: 1,
      ToyTopList: toyTopList,
    },
  };
}

function buildPvpRaceProto(st1, st2, raceType) {
  const raceId = ++st1.nextRaceId;
  return PlayerDbDataProto.RaceProto.encode({
    RaceID: raceId,
    RaceType: raceType || 1,
    RaceStep: 1,
    BoutList: [
      {
        idx: 1,
        val: {
          BoutBeginTime: Math.floor(Date.now() / 1000),
          RandomSeed: Math.floor(Math.random() * 1000000) + 1,
          BoutPlayers: [
            { idx: 0, val: { ToyTopIdx: 0, PointX: -120, PointY: 0 } },
            { idx: 1, val: { ToyTopIdx: 0, PointX: 120, PointY: 0 } },
          ],
        },
      },
    ],
    RacePlayers: [buildPlayerRaceEntry(st1, 0), buildPlayerRaceEntry(st2, 1)],
  }).finish();
}

function buildRaceProto(raceType, opponentName = null, opponentParts = null, opponentLevel = null, survival = null) {
  const raceId = survival?.id ?? ++playerState.nextRaceId;
  const bot = opponentParts ? null : pickRobotOpponent(raceType, playerState.level);
  const racePlayers = [
    buildPlayerRaceEntry(playerState, 0),
    {
      idx: 1,
      val: {
        Id: bot?.id || 20001,
        NickName: opponentName || bot?.name || "Rival Bot",
        Level: opponentLevel || bot?.level || 5,
        Score: 1000,
        MainTop: 1,
        Emitter: bot?.emitter || 1396846640,
        EmitterStar: 1,
        BattleScene: 1,
        ToyTopList: opponentParts || bot.parts,
      },
    },
  ];
  const boutPlayers = [
    { idx: 0, val: { ToyTopIdx: 0, PointX: -120, PointY: 0 } },
    { idx: 1, val: { ToyTopIdx: 0, PointX: 120, PointY: 0 } },
  ];
  if (raceType === Logic.E_RaceType.MPO_RACE) {
    // onBoutBegin subtracts one from the selected top index.
    for (const chair of boutPlayers) chair.val.ToyTopIdx = 1;
    boutPlayers.push({ idx: 2, val: { ToyTopIdx: 1, PointX: 0, PointY: 120 } });
    // The lobby represents 81 entrants, but the game scene loads every
    // RacePlayers entry into a single three-chair match.
    for (let i = 2; i < boutPlayers.length; i++) {
      const extraBot = pickRobotOpponent(raceType, playerState.level);
      racePlayers.push({
        idx: i,
        val: {
          Id: 20000 + i,
          NickName: extraBot?.name ? `${extraBot.name} ${i}` : `Survivor ${i}`,
          Level: extraBot?.level || 5,
          Score: 1000,
          MainTop: 1,
          Emitter: extraBot?.emitter || 1396846640,
          EmitterStar: 1,
          BattleScene: 1,
          ToyTopList: extraBot.parts,
        },
      });
    }
  }
  return PlayerDbDataProto.RaceProto.encode({
    RaceID: raceId,
    RaceType: raceType || 1,
    RaceStep: survival?.step ?? 1,
    BoutList: [
      {
        idx: survival?.step ?? 1,
        val: {
          BoutBeginTime: Math.floor(Date.now() / 1000),
          RandomSeed: Math.floor(Math.random() * 1000000) + 1,
          BoutPlayers: boutPlayers,
        },
      },
    ],
    RacePlayers: racePlayers,
  }).finish();
}

// Completed nodes contain selected exports. Pending nodes contain unclaimed options.
// Rebuild missing counts from older saves without stacking them on every login.
function restoreAdventureModules(map) {
  if (!map?.Version || !map.PlayerStatus || map.MapId) return;
  const counts = new Map();
  for (const node of map.Nodes || []) {
    if (node.val.Status !== 3) continue;
    for (const choice of node.val.Event?.LocationExports || []) {
      const ex = rogueExportByKey.get(choice.val);
      if (ex?.RewardType !== 2 || !ex.ExportItemId) continue;
      counts.set(ex.ExportItemId, (counts.get(ex.ExportItemId) || 0) + ex.ExportNum);
    }
  }
  const buffs = map.PlayerStatus.EventBuff ??= [];
  for (const [idx, val] of counts) {
    const existing = buffs.find(entry => entry.idx === idx);
    if (existing) existing.val = Math.max(existing.val, val);
    else buffs.push({ idx, val });
  }
}

function buildRoguePlayerStatus(initToyTops = [], location = 0) {
  const mainLu = getMainLineup();
  const toyTops = (mainLu?.ToyTops || []).map((entry, i) => {
    const parts = [];
    for (const pid of [entry.val?.Top, entry.val?.Mid, entry.val?.Bot]) {
      if (!pid) continue;
      const pInfo = playerState.topParts.get(pid) || playerState.midParts.get(pid) || playerState.botParts.get(pid) || { Level: 5 };
      parts.push({ idx: pid, val: { Level: pInfo.Level || 5, CurSkin: pInfo.CurSkin || 0 } });
    }
    return {
      idx: entry.idx || i + 1,
      val: {
        HP: initToyTops[i]?.hp || 5000,
        Parts: parts,
      },
    };
  });
  return {
    Location: location,
    MainTop: mainLu?.MainTop || 1,
    Emitter: mainLu?.Emitter || 1396846640,
    ToyTops: toyTops,
    EventBuff: [],
  };
}

function toRogueLikeEventProto(ev) {
  const rawExports = ev?.LocationExports || [];
  const locExports = rawExports.map((v, i) => (typeof v === "object" && v !== null ? v : { idx: i, val: v }));
  return {
    EventId: ev?.EventId || 0,
    LocationExports: locExports,
    ExportBit: ev?.ExportBit || 0,
  };
}

function encodeRogueLikeInfo() {
  const ChapterRecords = [];
  for (const [chapter, tasks] of rogueExploreTasksByChapter) {
    const Tasks = [];
    for (const task of tasks) {
      const id = task.TaskId;
      const complete = playerState.rogueExploreDone.has(id);
      const count = playerState.rogueExploreProg.get(id) || 0;
      if (!complete && !count) continue;
      Tasks.push({ idx: id, val: {
        TaskId: id, Process: complete ? task.MaxProcess : count, RewardTime: complete ? 1 : 0,
      } });
    }
    if (Tasks.length) ChapterRecords.push({ idx: chapter, val: { Tasks } });
  }
  return PlayerDbDataProto.RogueLikeInfoProto.encode({
    RogueLikeMap: playerState.rogueMap || { Version: 0 },
    RogueLikeRecord: {
      ChapterRecords,
      EnterMapNum: playerState.rogueEnterMapNum || 0,
      LevelProcess: Array.from((playerState.rogueLevelProcess || new Map()).entries()).map(([idx, val]) => ({ idx, val })),
    },
  }).finish();
}

function buildStarterPlayerInfo() {
  const ds = playerState.dailyShop || shop.generate(playerState);
  return PlayerDbDataProto.PlayerInfoProto.encode({
    ObtainItemLimitedNum: [{idx:1227894833,val:progression.raceGold(playerState).limit}],
    SysInfo: {
      ServerTime: Math.floor(Date.now() / 1000) - 1514736000,
      ServerName: "Spiral Local",
    },
    DailyShop: {
      NextUpdateTime: ds.nextUpdateTime + 8 * 3600, // client epoch is UTC+8
      ItemList: shop.stockPacket(ds.items),
    },
    RankPrefix: "local",
  }).finish();
}

function frameMessage(protoId, payloadUint8) {
  const payload = Buffer.from(payloadUint8 || []);
  const frame = Buffer.allocUnsafe(6 + payload.length);
  frame.writeUInt32BE(frame.length, 0);
  frame.writeUInt16BE(protoId, 4);
  payload.copy(frame, 6);
  return frame;
}

function encodeWsFrame(dataBuf, opcode = 0x02) {
  const len = dataBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, dataBuf]);
}

function sendGameMsg(socket, protoId, payloadUint8) {
  if (protoId === 1 && socket.goldLevel !== undefined && socket.goldLevel !== playerState.level) {
    sendGameMsg(socket, 2, buildStarterPlayerInfo());
  }
  if (protoId === 2) socket.goldLevel = playerState.level;
  const framed = frameMessage(protoId, payloadUint8);
  const frame = encodeWsFrame(framed, 0x02);
  if (batch) batch.replies.push([socket,frame]);
  else socket.write(frame);
}

// --- HTTP Area / Login / Auth Server ---
let lastUnhandledProto = null;
function publicAccount(name, hash) {
  return !name || /^(player1|spiralplayer)$/i.test(name) ? "Player-" + hash.slice(0,12) : name;
}

function trusted(profile, hash) {
  return !!hash && (profile?.deviceHash === hash || profile?.linkedDevices?.includes(hash));
}

const attempts = new Map();
let hashing = false;
function limited(key) {
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || now >= entry.end) {
    if (attempts.size >= 5000) {
      for (const [k,v] of attempts) if (now >= v.end) attempts.delete(k);
      if (attempts.size >= 5000) return true;
    }
    attempts.set(key,entry={end:now+60000,count:0});
  }
  return ++entry.count > 10;
}

async function passwordLogin(req,res,setup) {
  const hash = deviceHash(req);
  if (!secureLogin || req.method !== "POST" || !hash || hash === ownerHash ||
      req.headers["content-type"] !== "application/json" || limited(hash)) return deny(res);
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 2048) return deny(res);
    }
    const {account,password} = JSON.parse(raw);
    if (typeof account !== "string" || !account.trim() || account.length > 48 ||
        typeof password !== "string" || password.length < 15 || password.length > 128) return deny(res);
    const name = publicAccount(account.trim(),hash).toLowerCase();
    if (limited("name:"+name)) return deny(res);
    const row = await store.account(name);
    if (!row || row.player_id === progression.OWNER_ID) return deny(res);
    const id = row.player_id;
    const initial = (await store.load(id)).state.profile;
    const prior = initial.passwordRecord;
    if (setup ? prior || !trusted(initial,hash) : !prior) return deny(res);
    // Bound memory on small instances. Never block the game queue on scrypt.
    if (hashing) {
      res.writeHead(429,{"Cache-Control":"no-store","Retry-After":"2"});
      return res.end();
    }
    hashing = true;
    const salt = prior?.salt || crypto.randomBytes(16).toString("hex");
    let key;
    try {
      key = await require("node:util").promisify(crypto.scrypt)(password,salt,32,
        {N:131072,r:8,p:1,maxmem:192*1024*1024});
    } finally { hashing = false; }
    if (prior && !crypto.timingSafeEqual(key,Buffer.from(prior.digest,"hex"))) return deny(res);
    const ok = await enqueue(async () => {
      const {state,revision} = await store.load(id);
      const profile = state.profile;
      if (setup) {
        if (profile.passwordRecord || !trusted(profile,hash)) return false;
        profile.passwordRecord = {salt,digest:key.toString("hex")};
      } else {
        if (profile.passwordRecord?.digest !== prior.digest) return false;
        if (trusted(profile,hash)) return true;
        const devices = profile.linkedDevices ??= [];
        if (devices.length >= 4) return false;
        devices.push(hash);
      }
      await saveAccount(id,state,revision);
      return true;
    });
    if (!ok) return deny(res);
    res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});
    res.end(JSON.stringify({code:"ok",account:row.account_name}));
  } catch { deny(res); }
}

async function saveAccount(id,state,revision) {
  const next = await store.checkpoint(state,revision);
  // Keep active Survival timers attached to the live object.
  const cached = playersById.get(id);
  if (cached && revisions.get(id) === revision) {
    cached.profile = state.profile;
    revisions.set(id,next);
  } else await loadCheckpoint(id);
}

async function recoverAccount(req, res, restore) {
  const hash = deviceHash(req);
  if (!secureLogin || req.method !== "POST" || !hash || hash === ownerHash) return deny(res);
  try {
    const name = decodeURIComponent(req.headers["x-spiral-account"] || "").trim();
    const code = req.headers["x-spiral-recovery"] || "";
    if (restore && !/^\d{1,10}-[0-9a-f]{32}$/.test(code)) return deny(res);
    if (!restore && (!name || name.length > 48)) return deny(res);
    const row = restore ? await store.account(null, Number(code.split("-")[0]))
      : await store.account(publicAccount(name,hash).toLowerCase());
    if (!row || row.player_id === progression.OWNER_ID) return deny(res);
    const id = row.player_id;
    const result = await enqueue(async () => {
      const {state,revision} = await store.load(id);
      const profile = state.profile;
      if (!profile?.deviceHash) return;
      const digest = value => crypto.createHash("sha256").update(value).digest("hex");
      let reply;
      if (restore) {
        if (!profile.recoveryHash || digest(code) !== profile.recoveryHash || hash === profile.deviceHash) return;
        profile.deviceHash = hash;
        profile.loginVersion = (profile.loginVersion || 0) + 1;
        delete profile.recoveryHash;
        delete profile.passwordRecord;
        delete profile.linkedDevices;
        reply = {account:row.account_name};
      } else {
        if (!trusted(profile,hash)) return;
        const recovery = id + "-" + crypto.randomBytes(16).toString("hex");
        profile.recoveryHash = digest(recovery);
        reply = {recovery};
      }
      await saveAccount(id,state,revision);
      return reply;
    });
    if (!result) return deny(res);
    res.writeHead(200, {"Content-Type":"application/json","Cache-Control":"no-store"});
    res.end(JSON.stringify({code:"ok",...result}));
  } catch {
    deny(res);
  }
}

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1:" + HTTP_PORT}`);
  const hostHeader = req.headers.host || `127.0.0.1:${HTTP_PORT}`;
  const hostname = hostHeader.split(":")[0];
  console.log(`[HTTP] ${req.method} ${url.pathname} (Host: ${hostHeader})`);

  res.setHeader("Access-Control-Allow-Origin", "*");

  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true, loadedPlayers: playersById.size, uptime: Math.floor(process.uptime()),
      storage: store ? "postgres" : "json", adventureResume: true, lastUnhandledProto,
      revision: process.env.RENDER_GIT_COMMIT || null,
      survivalCheckpoints: true,
    }));
    return;
  }

  if (url.pathname.startsWith("/area/list") || url.pathname.startsWith("/area/data")) {
    const xfProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
    const proto = xfProto === "https" ? "https" : "http";
    const entryBase = PUBLIC_HTTP_ORIGIN ? `${PUBLIC_HTTP_ORIGIN}/` : `${proto}://${hostHeader}/`;
    const protoBytes = X3ComDef.areaRet.encode({
      code: 200,
      msg: "ok",
      deGroup: 1,
      areas: [
        { areaId: 1001, entry: entryBase, status: 2, mark: 0 },
        { areaId: 6001, entry: entryBase, status: 2, mark: 0 },
      ],
    }).finish();
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end(Buffer.from(protoBytes).toString("base64"));
    return;
  }

  if (url.pathname === "/account/password" || url.pathname === "/account/signin")
    return passwordLogin(req,res,url.pathname === "/account/password");
  if (url.pathname === "/account/backup" || url.pathname === "/account/restore")
    return recoverAccount(req,res,url.pathname === "/account/restore");

  if (url.pathname === "/login") {
    let account = (url.searchParams.get("account") || "player1").trim();
    const hash = deviceHash(req);
    if (secureLogin) {
      if (!hash) return deny(res);
      if (hash === ownerHash) account = "Shogun";
      else account = publicAccount(account,hash);
      if (hash !== ownerHash && (account.length > 48 || account.toLowerCase() === "shogun")) return deny(res);
    }
    let pid;
    try {
      if (store) {
        pid = await enqueue(async () => {
          const id = await store.register(account.trim().toLowerCase() || "player1", newId => {
            const fresh = createDefaultPlayerState(newId);
            if (secureLogin) fresh.profile.deviceHash = hash;
            return serializePlayerState(fresh);
          });
          await loadCheckpoint(id);
          await withCheckpoint(id,()=>{
            const st = getPlayerState(id);
            if (secureLogin) {
              if (id === progression.OWNER_ID) {
                if (hash !== ownerHash) throw Error("Owner key required");
              } else {
                st.profile ??= {};
                if (st.profile.deviceHash && !trusted(st.profile,hash)) throw Error("Account bound");
                if (!st.profile.deviceHash) {
                  st.profile.deviceHash = hash;
                  savePlayerState(st);
                }
              }
            }
            setName(st);
          });
          return id;
        });
      } else {
        pid = resolveAccountPlayerId(account);
        setName(getPlayerState(pid));
      }
    } catch (error) {
      if (["Owner key required","Account bound"].includes(error.message)) return deny(res);
      console.error("[SAVE] Login unavailable:", error.message);
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "save_unavailable" }));
      return;
    }
    res.setHeader("Cache-Control","no-store");
    function setName(st) {
      if (st.nickName === "SpiralPlayer" && account !== "player1") {
        st.nickName = account;
        savePlayerState(st);
      }
    }
    console.log(`[HTTP] Login player=${pid}`);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "ok", id: pid }));
    return;
  }

  if (url.pathname.startsWith("/auth/es")) {
    let loginVersion = 0;
    const pid = Number(url.searchParams.get("account")) || (secureLogin ? null : 10001);
    if (secureLogin) {
      const hash = deviceHash(req);
      if (!hash || !Number.isSafeInteger(pid)) return deny(res);
      try {
        const profile = pid === progression.OWNER_ID ? null : (await store.load(pid)).state.profile;
        const allowed = pid === progression.OWNER_ID ? hash === ownerHash : trusted(profile,hash);
        loginVersion = profile?.loginVersion ?? 0;
        if (!allowed) return deny(res);
      } catch { return deny(res); }
    }
    res.setHeader("Cache-Control","no-store");
    const xfProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
    const isHttps = xfProto === "https" || PUBLIC_HTTP_ORIGIN.startsWith("https://");
    const wsUrl = PUBLIC_WS_URL
      || (SINGLE_PORT
        ? (PUBLIC_HTTP_ORIGIN ? PUBLIC_HTTP_ORIGIN.replace(/^http/, "ws") : `${isHttps ? "wss" : "ws"}://${hostHeader}`)
        : `ws://${hostname}:${WS_PORT}`);
    const jwt = makeJwt({
      code: 1, // E_Code.E_OK
      playerid: pid,
      loginVersion,
      exp: Math.floor(Date.now()/1000)+86400,
      entry: wsUrl,
    });
    console.log(`[HTTP] Auth issued playerid=${pid} ws entry=${wsUrl}`);
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end(jwt);
    return;
  }

  if (url.pathname.startsWith("/account/")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: 200, data: [] }));
    return;
  }

  if (url.pathname.endsWith(".txt")) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Spiral Warrior\nSurvival Mode is available. Keep the app open during a match so it can reconnect after a brief interruption.");
    return;
  }

  if (url.pathname.endsWith(".json")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ notice: [] }));
    return;
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ code: 200 }));
});

// --- WebSocket Protobuf Game Server ---
const wsHttpServer = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("Spiral Warrior Local WebSocket Server");
});

function handleWsUpgrade(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash("sha1")
    .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");

  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  console.log("[WS] Client connected");

  let rxBuf = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    rxBuf = Buffer.concat([rxBuf, chunk]);
    while (rxBuf.length >= 2) {
      const b0 = rxBuf[0];
      const b1 = rxBuf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (rxBuf.length < 4) return;
        len = rxBuf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (rxBuf.length < 10) return;
        len = Number(rxBuf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (rxBuf.length < offset + maskLen + len) return;

      let payload = Buffer.from(rxBuf.subarray(offset + maskLen, offset + maskLen + len));
      if (masked) {
        const mask = rxBuf.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= mask[i % 4];
        }
      }
      rxBuf = rxBuf.subarray(offset + maskLen + len);

      if (opcode === 0x08) {
        socket.end();
        return;
      }
      if (opcode === 0x09) {
        socket.write(encodeWsFrame(payload, 0x0a));
        continue;
      }
      if (opcode === 0x02 || opcode === 0x01) {
        dispatchPacket(socket, payload);
      }
    }
  });

  socket.on("close", () => {
    clearSurvival(socket);
    for (const [, q] of pvpQueue.entries()) {
      const idx = q.findIndex((x) => x.socket === socket);
      if (idx >= 0) q.splice(idx, 1);
    }
    const match = activePvpMatches.get(socket);
    if (match) {
      activePvpMatches.delete(socket);
      activePvpMatches.delete(match.opponentSocket);
    }
    console.log("[WS] Client disconnected");
  });
  socket.on("error", (err) => console.log("[WS] Socket error:", err.message));
}

httpServer.on("upgrade", handleWsUpgrade);
wsHttpServer.on("upgrade", handleWsUpgrade);

function stopSurvivalSearch(socket) {
  clearTimeout(socket.survivalTimer);
  clearInterval(socket.survivalCountTimer);
}

function clearSurvival(socket) {
  stopSurvivalSearch(socket);
  delete socket.survival;
}

function sendBout(socket, boutOpr, fields = {}) {
  sendGameMsg(socket, Logic.ERequestTypes.ESC_BoutOpr,
    Logic.SC_BoutOpr.encode({ boutOpr, ...fields }).finish());
}

function selectCompetitionItems(boxId,level) {
  const groups = new Map();
  for (const row of chanceByBox.get(boxId) || []) {
    if (!groups.has(row.RandomIndex)) groups.set(row.RandomIndex,[]);
    groups.get(row.RandomIndex).push(row);
  }
  const items = [];
  for (const rows of groups.values()) {
    const row = pickWeightedRow(rows);
    const id = row.reward.ID;
    const count = level == null ? row.NumRank1 || row.reward.Num || 1 : competitionQuantity(row,level);
    if (chanceByBox.has(id)) {
      for (let i=0;i<count;i++) items.push(...openBoxLeaves(id,0,level));
    } else items.push({ID:id,Num:count});
  }
  return items;
}

function openCompetitionBox(boxId) {
  const items = selectCompetitionItems(boxId);
  for (const item of items) grantItem(item.ID,item.Num);
  return items;
}

function queryChampionship(socket) {
  const op = Logic.E_BoutOpr;
  const settlement = championship.qualify(playerState);
  if (!settlement) return sendBout(socket,op.E_RACE_QUERY_CHAMPION);
  const {delta,place,direct,box} = settlement;
  const rewards = box ? [{BoxId:box,ItemInfos:openCompetitionBox(box)}] : [];
  savePlayerState();
  sendGameMsg(socket,1,encodeCurrentPlayerData());
  sendBout(socket,op.E_RACE_CHAMPION_CALC,{
    param1:delta,param2:place,param3:direct ? 1 : -1,
    RaceReward:{GetItemFrom:2,BoxList:rewards}
  });
}

function championshipBout(socket, req) {
  const op = Logic.E_BoutOpr;
  const profile = playerState.profile;
  const history = playerState.raceHistory.get(Logic.E_RaceType.CHAMPION_RACE);
  const opponent = String(req.RaceID);
  const entry = {opponent, slot:req.param1, league:req.param3};
  const matches = match => match && match.opponent === opponent &&
    match.slot === entry.slot && match.league === entry.league;
  if (req.boutOpr === op.E_RACE_CHAMPION_ENTER) {
    if (matches(profile.championPending)) return sendBout(socket,req.boutOpr);
    if (!history || opponent === "0" || opponent === String(playerState.id))
      return sendBout(socket,op.E_RACE_CHAMPION_INVALID_ENEMY);
    if (entry.league !== history.LeagueIndex) return sendBout(socket,op.E_RACE_CHAMPION_INDEX_ERROR);
    if (entry.slot < 0 || entry.slot >= 15 ||
        !championship.standings(playerState,history.RaceScore,history.Win)
          .some(row=>row.id === opponent && row.joinIdx === entry.slot))
      return sendBout(socket,op.E_RACE_CHAMPION_INVALID_ENEMY);
    if (history.Win & championship.bit(entry.slot)) return sendBout(socket,op.E_RACE_CHAMPION_HAS_WIN);
    const cost = 1 + (history.LoseTimes?.find(x=>String(x.idx)===opponent)?.val || 0);
    if (history.Vouchers < cost) return sendBout(socket,op.E_RACE_CHAMPION_VOUCHERS_ERROR);
    history.Vouchers -= cost;
    achievements.add(playerState,"CHAMPION_RACE");
    profile.championPending = entry;
    progression.progress(playerState,39,1,req.raceType);
    savePlayerState();
    sendGameMsg(socket,1,encodeCurrentPlayerData());
    return sendBout(socket,req.boutOpr);
  }
  if (!matches(profile.championPending)) {
    if (matches(profile.championResult))
      return sendBout(socket,req.boutOpr,{WinChair:profile.championResult.won ? 0 : 1,
        param3:profile.championResult.direct ? 1 : 0});
    return sendBout(socket,op.E_RACE_CHAMPION_INVALID_ENEMY);
  }
  const won = req.param2 === 1;
  delete profile.championPending;
  profile.championResult = {...entry,won};
  const tier = championshipRewards.find(row=>row.minParam <= history.RaceScore &&
    history.RaceScore <= row.maxParam);
  const rewards = [...((won ? tier?.WinReward : tier?.LoseReward) || [])];
  if (playerState.id !== progression.OWNER_ID) rewards.push({ID:1227894837,Num:won ? 15 : 5});
  if (won) {
    achievements.add(playerState,"wins");
    (profile.championWins ??= []).push(opponent);
    history.Win |= championship.bit(entry.slot);
    profile.championResult.direct = championship.wins(history.Win) >=
      championship.ranks.get(history.RaceScore).directLevelupWinNum;
    history.StreakWinning++;
    history.MaxStreakWinning = Math.max(history.MaxStreakWinning,history.StreakWinning);
    const boxes = profile.championBoxes ??= [];
    if (boxes.length < 4) {
      const index = profile.championBoxIndex || 0;
      const id = championshipBoxes[index % championshipBoxes.length].RacePorcessGetBoxIDOrder;
      if (chanceByBox.has(id)) {
        profile.championBoxIndex = index+1;
        boxes.push({idx:index+1,val:{ItemID:id,CanOpenTime:index===0 ? 1 : 0,ReadyCountDownTime:0,Pile:1}});
      }
    }
  } else {
    history.Lose++;
    history.StreakWinning = 0;
    const losses = history.LoseTimes ??= [];
    const record = losses.find(x=>String(x.idx)===opponent);
    if (record) record.val++;
    else losses.push({idx:opponent,val:1});
  }
  profile.dailyGames = (profile.dailyGames || 0)+1;
  progression.progress(playerState,0,1,req.raceType);
  const {directInfos,boxList} = grantRewardsList(progression.raceRewards(playerState,rewards));
  savePlayerState();
  sendGameMsg(socket,1,encodeCurrentPlayerData());
  sendBout(socket,req.boutOpr,{WinChair:won ? 0 : 1,
    param3:profile.championResult.direct ? 1 : 0,
    RaceReward:{GetItemFrom:2,Items:{ItemInfos:directInfos},BoxList:boxList}});
}

function syncSurvivalRace(socket, race) {
  const bytes = PlayerDbDataProto.RaceProto.encode(race).finish();
  socket.survival.race = Buffer.from(bytes).toString("base64");
  savePlayerState();
  sendGameMsg(socket, 4, bytes);
}

function openSurvivalStage(socket) {
  const run = socket.survival;
  const type = Logic.E_RaceType.MPO_RACE;
  const op = Logic.E_BoutOpr;
  run.phase = "search";
  run.picks = [];
  const race = buildRaceProto(type, null, null, null, run);
  run.race = Buffer.from(race).toString("base64");
  const history = playerState.raceHistory.get(type);
  const tutorial = run.step === 1 && !(history?.Win || history?.Lose || history?.Tied);
  run.deadline = tutorial ? null : Date.now() + (run.step === 1 ? 60000 : 49000);
  playerState.survival = run;
  savePlayerState();
  sendGameMsg(socket, 4, race);
  // Only the initial lobby adds 80 portraits to the reported count.
  sendBout(socket, op.E_MPO_WAITING_OTHER_OVER, {param1: run.step === 1 ? 1 : run.remaining});
  scheduleSurvivalSearch(socket);
}

function scheduleSurvivalSearch(socket) {
  stopSurvivalSearch(socket);
  const run = socket.survival;
  const owner = playerState;
  if (run?.phase !== "search" || !run.deadline) return;
  const active = () => !socket.destroyed && run === owner.survival &&
    run === socket.survival && run.phase === "search";
  // Exploring can miss the initial count while the battle scene is unloading.
  // Stage one animates its own lobby count, so leave it alone.
  if (run.step > 1) {
    const refresh = () => {
      if (!active()) return clearInterval(socket.survivalCountTimer);
      sendBout(socket, Logic.E_BoutOpr.E_MPO_WAITING_OTHER_OVER, {param1: run.remaining});
    };
    socket.survivalCountTimer = setInterval(refresh, 3000);
    socket.survivalCountTimer.unref();
  }
  socket.survivalTimer = setTimeout(() => {
    clearInterval(socket.survivalCountTimer);
    if (active()) {
      sendBout(socket, Logic.E_BoutOpr.E_MPO_NOTIFY_REPORT_EQUIPMENT);
    }
  }, Math.max(0, run.deadline - Date.now()));
  socket.survivalTimer.unref();
}

function handleGamePacket(socket, packet) {
  if (packet.length < 6) return;
  const totalLen = packet.readUInt32BE(0);
  const protoId = packet.readUInt16BE(4);
  const body = packet.subarray(6);
  const name = Logic.ERequestTypes[protoId] || `UNKNOWN_${protoId}`;
  if (protoId !== Logic.ERequestTypes.ECS_Tick) {
    console.log(`[WS] <- protoId=${protoId} (${name}) len=${totalLen} body=${body.length}B`);
  }

  if (protoId === Logic.ERequestTypes.ECS_LoginNode) {
    clearSurvival(socket);
    const req = Logic.CS_LoginNode.decode(body);
    const pid = parseJwtPlayerId(req.logicToken);
    try {
      playerState = getPlayerState(pid);
    } catch (error) {
      console.error("[SAVE] Player unavailable:", error.message);
      socket.destroy();
      return;
    }
    socketToPlayerId.set(socket, pid);
    const checkpoint = playerState.survival;
    if (checkpoint && Number(req.reLoginKey) !== 0) {
      // Replace the object so a superseded connection cannot settle the same run.
      socket.survival = playerState.survival = {...checkpoint};
    } else if (checkpoint) {
      delete playerState.survival;
      savePlayerState();
    }
    if (shop.rollover(playerState,Math.floor(Date.now()/1000)) || !playerState.dailyShop?.slotted) {
      shop.generate(playerState);
      savePlayerState();
    }
    // Preserve the previous backup when a reconnect changes no gameplay data.
    const beforeLogin = JSON.stringify(serializePlayerState(playerState));
    progression.login(playerState);
    championship.prepare(playerState);
    const loginChanged = beforeLogin !== JSON.stringify(serializePlayerState(playerState));
    if (!req.reLoginKey) playerState.profile.lastLogin = Math.floor(Date.now()/1000);
    if (loginChanged || (store && !req.reLoginKey)) savePlayerState();
    console.log(`[WS] LoginNode id=${pid}`);

    // Sync initial player blobs 1..8
    sendGameMsg(socket, 1, encodeCurrentPlayerData());
    sendGameMsg(socket, 2, buildStarterPlayerInfo());
    sendGameMsg(socket, 3, encodeAllStaticShop());
    sendGameMsg(socket, 4, socket.survival
      ? Buffer.from(socket.survival.race, "base64")
      : PlayerDbDataProto.RaceProto.encode({ RaceID: 0 }).finish());
    sendGameMsg(socket, 5, encodeRogueLikeInfo());
    sendGameMsg(socket, 6, PlayerDbDataProto.SecretAreaInfoProto.encode({ Key: playerState.secretAreaKey ?? 3 }).finish());
    sendGameMsg(socket, 7, PlayerDbDataProto.DataToolProto.encode({}).finish());
    sendGameMsg(socket, 8, PlayerDbDataProto.ForbiddenInfoProto.encode({ NextCanLoginTime: 0 }).finish());

    const loginResp = Logic.SC_Login.encode({
      id: playerState.id,
      code: 1, // E_Code.E_OK
      ChapterNum: 1,
      LeagueInfo: {
        LeagueIndex: playerState.raceHistory.get(5).LeagueIndex,
        BeginTime: championship.day()*86400,
        EndTime: (championship.day()+1)*86400,
      },
      isRealNameAuth: 1,
      CanInvite: 0,
      ReLoginKey: 1,
    }).finish();
    sendGameMsg(socket, Logic.ERequestTypes.ESC_Login, loginResp);
    scheduleSurvivalSearch(socket);
    console.log("[WS] -> Sent initial state + AllStaticShop + ESC_Login (E_OK)");
    return;
  }

  playerState = getPlayerState(socketToPlayerId.get(socket) || 10001);

  if (protoId === Logic.ERequestTypes.ECS_Tick) {
    sendGameMsg(socket, Logic.ERequestTypes.ESC_Tick, Logic.SC_Tick.encode({}).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_Echo) {
    sendGameMsg(socket, Logic.ERequestTypes.ESC_Echo, Logic.SC_Echo.encode({}).finish());
    return;
  }

  if ((protoId === Logic.ERequestTypes.ECS_ShopOpr || protoId === Logic.ERequestTypes.ECS_InformationOpr) &&
      shop.rollover(playerState,Math.floor(Date.now()/1000))) {
    shop.generate(playerState);
    savePlayerState();
    sendGameMsg(socket,2,buildStarterPlayerInfo());
    sendGameMsg(socket,1,encodeCurrentPlayerData());
  }
  const mask = resources.flags(playerState);
  const freeMoney = mask & resources.CURRENCY;
  const freeEnergy = mask & resources.ENERGY;
  const freeParts = mask & resources.MATERIALS;
  // Assisted accounts have no shared rank. Championship standings are local bots.
  if (mask && protoId === Logic.ERequestTypes.ECS_LightRank) {
    const {rankType} = Logic.CS_LightRank.decode(body);
    sendGameMsg(socket, Logic.ERequestTypes.ESC_LightRank, Logic.SC_LightRank.encode({
      code:Logic.E_LightSysCode.LightRankSuc, rank:0, rankType
    }).finish());
    return;
  }
  if (protoId === Logic.ERequestTypes.ECS_ItemOpr) {
    const req = Logic.CS_ItemOpr.decode(body);
    console.log("[WS] ItemOpr:", JSON.stringify(req));
    const startBox = req.itemOpr === Logic.E_ItemOpr.E_ITEM_BOX_COUNTDOWN;
    if ((startBox || req.itemOpr === Logic.E_ItemOpr.E_ITEM_USE_ITEM) && itemById.get(req.itemKey)?.itemType === 6) {
      const boxes = playerState.profile.championBoxes || [];
      const at = boxes.findIndex(box=>box.idx === req.param1 && box.val.ItemID === req.itemKey);
      const ret = Logic.E_ItemOprRet;
      const ack = itemOprRet => sendGameMsg(socket,Logic.ERequestTypes.ESC_ItemOpr,
        Logic.SC_ItemOpr.encode({itemOprRet,itemKey:req.itemKey}).finish());
      if (at < 0) return ack(ret.E_ITEMRET_INVALIDITEM);
      const now = championship.seconds();
      const delay = itemById.get(req.itemKey).DelayOpenTime;
      const action = championship.chestAction(boxes,boxes[at],startBox ? "start" :
        req.param2 === 1 ? "claim" : "speed",now);
      if (action.status === "busy" || action.status === "waiting") return ack(ret.E_ITEMRET_COUNTING_DOWN);
      if (action.status === "unchanged") return ack(ret.E_ITEMRET_SUCCEED);
      if (action.status === "start") {
        boxes[at].val.CanOpenTime = now+delay;
        savePlayerState();
        sendGameMsg(socket,1,encodeCurrentPlayerData());
        return ack(ret.E_ITEMRET_SUCCEED);
      }
      if (action.status === "speed") {
        const remaining = Math.min(delay,action.remaining);
        const cost = remaining<600 ? 0 : Math.ceil(remaining/1200);
        if (!freeMoney && playerState.diamond < cost) return ack(ret.E_ITEMRET_MONEY_NOT_ENOUGH);
        if (!freeMoney) playerState.diamond -= cost;
      }
      achievements.add(playerState,"chests");
      const items = openCompetitionBox(req.itemKey);
      boxes.splice(at,1);
      savePlayerState();
      sendGameMsg(socket,1,encodeCurrentPlayerData(req.param1));
      sendGameMsg(socket,Logic.ERequestTypes.ESC_GetItems,Logic.SC_GetItems.encode({
        GetItemFrom:Logic.GetItemFrom.GIF_OPENBOX,KeyParam:req.itemKey,Items:{ItemInfos:items}
      }).finish());
      sendGameMsg(socket,Logic.ERequestTypes.ESC_ItemOpr,Logic.SC_ItemOpr.encode({
        itemOprRet:Logic.E_ItemOprRet.E_ITEMRET_USE_OK,itemKey:req.itemKey
      }).finish());
      return;
    }
    if (req.itemOpr === 6) {
      const part = getPartMapForId(req.itemKey)?.get(req.itemKey);
      const index = req.param1;
      const allowed = part && index >= 0 && index < 31 && (!index || (part.Skin & (1 << index)));
      if (allowed) {
        part.CurSkin = index;
        savePlayerState();
        sendGameMsg(socket,1,encodeCurrentPlayerData());
      }
      sendGameMsg(socket, Logic.ERequestTypes.ESC_ItemOpr, Logic.SC_ItemOpr.encode({
        itemOprRet:allowed ? 16 : 1, itemKey:req.itemKey
      }).finish());
      return;
    }
    if (req.itemOpr === 1) {
      const part = playerState.topParts.get(req.itemKey) || playerState.midParts.get(req.itemKey) || playerState.botParts.get(req.itemKey);
      if (part && part.Level >= progression.partCap(req.itemKey)) {
        sendGameMsg(socket, Logic.ERequestTypes.ESC_ItemOpr, Logic.SC_ItemOpr.encode({
          itemOprRet: Logic.E_ItemOprRet.E_ITEMRET_MAX_LEVEL, itemKey: req.itemKey
        }).finish());
        return;
      }
      const cost = part && progression.partCost(req.itemKey,part.Level);
      const gold = cost?.item?.find(item=>item.id === 1227894833)?.num;
      if (!Number.isInteger(gold) || gold < 0 || !Number.isInteger(cost.piece) ||
          cost.piece < 0 || (!freeParts && (part.Piece || 0) < cost.piece)) {
        sendGameMsg(socket, Logic.ERequestTypes.ESC_ItemOpr, Logic.SC_ItemOpr.encode({
          itemOprRet: Logic.E_ItemOprRet.E_ITEMRET_COST_NOT_ENOUGH, itemKey: req.itemKey
        }).finish());
        return;
      }
      if (!freeMoney && playerState.gold < gold) {
        sendGameMsg(socket, Logic.ERequestTypes.ESC_ItemOpr, Logic.SC_ItemOpr.encode({
          itemOprRet: Logic.E_ItemOprRet.E_ITEMRET_MONEY_NOT_ENOUGH, itemKey: req.itemKey
        }).finish());
        return;
      }
      part.Level += 1;
      if (!freeParts) part.Piece = (part.Piece || 0) - cost.piece;
      if (!freeMoney) {
        playerState.gold -= gold;
        recordGoldSpent(gold);
      }
      for (const item of cost.item) if (item.num < 0) grantItem(item.id,-item.num);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(socket, Logic.ERequestTypes.ESC_ItemOpr, Logic.SC_ItemOpr.encode({ itemOprRet: 11, itemKey: req.itemKey }).finish());
      return;
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_ItemOpr, Logic.SC_ItemOpr.encode({ itemOprRet: 16, itemKey: req.itemKey }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_InformationOpr) {
    const req = Logic.CS_InformationOpr.decode(body);
    // RC7 uses 90 to read and 91 to replace the three gameplay flags.
    if (req.OprType === 90 || req.OprType === 91) {
      if (req.OprType === 91 && Object.hasOwn(req,"iParam") && resources.setFlags(playerState,req.iParam)) {
        savePlayerState();
        sendGameMsg(socket, 1, encodeCurrentPlayerData());
      }
      sendGameMsg(socket, Logic.ERequestTypes.ESC_InformationOpr, Logic.SC_InformationOpr.encode({
        OprType:req.OprType, code:1, ItemID:100 + resources.flags(playerState)
      }).finish());
      return;
    }
    console.log("[WS] InformationOpr:", req.OprType, "iParam=", req.iParam, "str=", req.strParam);
    let dirty = false;
    if (req.OprType === 4 && req.strParam &&
        (playerState.id === progression.OWNER_ID || req.strParam.trim().toLowerCase() !== "shogun")) {
      playerState.nickName = req.strParam;
      dirty = true;
    } else if (req.OprType === 11) {
      playerState.guideStep = (playerState.guideStep || 0) | (req.iParam || 0);
      dirty = true;
    } else if (req.OprType === 22) {
      const refreshed = shop.refresh(playerState,req.iParam,freeMoney);
      if (refreshed) {
        savePlayerState();
        sendGameMsg(socket,1,encodeCurrentPlayerData());
        sendGameMsg(socket,2,buildStarterPlayerInfo());
      }
      sendGameMsg(socket,Logic.ERequestTypes.ESC_InformationOpr,Logic.SC_InformationOpr.encode({
        OprType:req.OprType,code:refreshed ? Logic.E_CommonCode.E_OPR_SUCCEED : Logic.E_CommonCode.E_OPR_FAILED
      }).finish());
      return;
    } else if ([1,2,21,24,25].includes(req.OprType)) {
      const type = itemById.get(req.iParam)?.itemType;
      const field = ({1:"HeadIcon",2:"Language",21:"Power",24:({26:"HeadFrame",37:"BubbleFrame",38:"PlayerCard"})[type],25:"CurScene"})[req.OprType];
      const value = req.OprType === 1 ? req.strParam || String(req.iParam) : req.iParam;
      if (field && playerState.profile[field] !== value) {
        playerState.profile[field] = value;
        dirty = true;
      }
    } else if ([7, 8, 9, 10, 12].includes(req.OprType)) {
      const lIdx = req.iParam || 1;
      const lp = req.byParam && req.byParam.length ? PlayerDbDataProto.LineupProto.decode(req.byParam) : {};
      let target = playerState.lineups.get(lIdx);
      if (!target) {
        target = {
          ToyTops: [
            { idx: 1, val: { Top: 2001, Mid: 2002, Bot: 2003 } },
            { idx: 2, val: { Top: 2004, Mid: 2005, Bot: 2006 } },
            { idx: 3, val: { Top: 2028, Mid: 2029, Bot: 2030 } },
          ],
          MainTop: 1,
          Status: 0,
          Name: `Team ${lIdx}`,
          Emitter: 1396846640,
        };
        playerState.lineups.set(lIdx, target);
      }
      if (req.OprType === 7 && lp.Status) {
        for (const [, lu] of playerState.lineups) lu.Status &= ~lp.Status;
        target.Status |= lp.Status;
      }
      if (lp.MainTop) target.MainTop = lp.MainTop;
      if (lp.Emitter) target.Emitter = lp.Emitter;
      if (lp.ToyTops && lp.ToyTops.length) {
        for (const tEntry of lp.ToyTops) {
          const cur = target.ToyTops.find((x) => x.idx === tEntry.idx);
          if (cur && tEntry.val) {
            if (tEntry.val.Top) cur.val.Top = tEntry.val.Top;
            if (tEntry.val.Mid) cur.val.Mid = tEntry.val.Mid;
            if (tEntry.val.Bot) cur.val.Bot = tEntry.val.Bot;
          } else if (tEntry.val) {
            target.ToyTops.push(tEntry);
          }
        }
      }
      dirty = true;
    }
    if (dirty) {
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_InformationOpr, Logic.SC_InformationOpr.encode({ OprType: req.OprType, code: 1 }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_BoutOpr) {
    const req = Logic.CS_BoutOpr.decode(body);
    console.log("[WS] BoutOpr:", JSON.stringify(req));
    const rt = req.raceType || 1;
    const op = Logic.E_BoutOpr;
    const mpo = rt === Logic.E_RaceType.MPO_RACE;
    if (rt === Logic.E_RaceType.CHAMPION_RACE && req.boutOpr === op.E_RACE_QUERY_CHAMPION)
      return queryChampionship(socket);
    if (rt === Logic.E_RaceType.CHAMPION_RACE &&
        [op.E_RACE_CHAMPION_ENTER,op.E_RACE_CHAMPION_WIN].includes(req.boutOpr))
      return championshipBout(socket,req);
    if (req.boutOpr === op.E_RACE_GUIDE_WIN && playerState.id !== progression.OWNER_ID) {
      const items = [];
      if (!playerState.profile.guideWin && !playerState.raceHistory.get(1)?.Win) {
        playerState.profile.guideWin = true;
        playerState.raceHistory.get(1).Win = 1;
        items.push({ID:1227894837, Num:5}, {ID:2001, Num:3});
        for (const item of items) grantItem(item.ID,item.Num);
        savePlayerState();
      }
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendBout(socket, op.E_RACE_GUIDE_WIN, {RaceReward:{GetItemFrom:2,Items:{ItemInfos:items}}});
      return;
    }
    if (socket.survival && socket.survival !== playerState.survival) return;
    if ([op.E_RACE_EXIT_GAMING, 10, 11].includes(req.boutOpr) && socket.survival) {
      clearSurvival(socket);
      delete playerState.survival;
      savePlayerState();
    }
    const run = mpo && socket.survival;
    const early = mpo && req.boutOpr === op.E_MPO_EARLY_DEATH;
    if (mpo && req.boutOpr === op.E_RACE_ROBOT_GAME) {
      if (!survivalRewards.has(req.param2)) return;
      achievements.add(playerState,"MPO_RACE");
      socket.survival = {id: ++playerState.nextRaceId, step: 1, remaining: 81, level: req.param2};
      openSurvivalStage(socket);
      sendBout(socket, req.boutOpr);
      return;
    }
    if (run && ((req.RaceStep && req.RaceStep !== run.step) ||
        (Number(req.RaceID) && Number(req.RaceID) !== run.id))) return;
    if (mpo && req.boutOpr === op.E_MPO_NEXT_STEP_RACE) {
      if (run?.phase !== "advanced") return;
      run.step++;
      run.remaining /= 3;
      openSurvivalStage(socket);
      return;
    }
    if (mpo && req.boutOpr === op.E_MPO_REPORT_EQUIPMENT) {
      if (run?.phase === "search") {
        stopSurvivalSearch(socket);
        run.phase = "choosing";
        const race = PlayerDbDataProto.RaceProto.decode(Buffer.from(run.race, "base64"));
        // Keep empty cells in the 3x3 grid for the client's resonance checks.
        race.RacePlayers[0].val.Equipments = Array.from({length: 9},
          (_, idx) => ({idx, val: req.Equipments[idx] || 0}));
        syncSurvivalRace(socket, race);
      } else if (run?.phase !== "choosing") return;
      sendBout(socket, req.boutOpr);
      return;
    }
    if (mpo && req.boutOpr === op.E_BOUT_BEGIN) {
      if (!run || !["choosing", "playing"].includes(run.phase)) return;
      const picks = run.picks ??= [];
      const round = req.param1;
      if (round < 0 || round > 2 || round > picks.length || round < picks.length - 1) return;
      if (round === picks.length) {
        const race = PlayerDbDataProto.RaceProto.decode(Buffer.from(run.race, "base64"));
        const bout = race.BoutList[0].val;
        const selected = [];
        for (const {idx, val} of bout.BoutPlayers) {
          const available = [1, 2, 3].filter(slot => !picks.some(previous => previous[idx] === slot));
          const slot = idx === 0 && available.includes(req.param2) ? req.param2 :
            available[Math.floor(Math.random() * available.length)];
          selected[idx] = val.ToyTopIdx = slot;
        }
        picks.push(selected);
        bout.BoutBeginTime = Math.floor(Date.now() / 1000);
        bout.RandomSeed = Math.floor(Math.random() * 1000000) + 1;
        run.phase = "playing";
        syncSurvivalRace(socket, race);
      } else {
        sendGameMsg(socket, 4, Buffer.from(run.race, "base64"));
      }
      sendBout(socket, op.E_BOUT_BEGIN);
      return;
    }
    if (req.boutOpr === 10 || req.boutOpr === 11) {
      if (progression.progress(playerState,39,1,rt)) savePlayerState();
      // Check if another real player is queued for live PvP
      if (!pvpQueue.has(rt)) pvpQueue.set(rt, []);
      const q = pvpQueue.get(rt);
      const waitingIdx = q.findIndex((x) => x.socket !== socket && x.playerId !== playerState.id && !x.socket.destroyed);
      if (waitingIdx >= 0 && req.boutOpr === 11) {
        const opp = q.splice(waitingIdx, 1)[0];
        const oppState = getPlayerState(opp.playerId);
        const raceBytes = buildPvpRaceProto(playerState, oppState, rt);
        activePvpMatches.set(socket, { opponentSocket: opp.socket, raceType: rt, chair: 0 });
        activePvpMatches.set(opp.socket, { opponentSocket: socket, raceType: rt, chair: 1 });
        sendGameMsg(socket, 4, raceBytes);
        sendGameMsg(opp.socket, 4, raceBytes);
        sendGameMsg(socket, Logic.ERequestTypes.ESC_BoutOpr, Logic.SC_BoutOpr.encode({ boutOpr: req.boutOpr }).finish());
        sendGameMsg(opp.socket, Logic.ERequestTypes.ESC_BoutOpr, Logic.SC_BoutOpr.encode({ boutOpr: req.boutOpr }).finish());
        return;
      }
      sendGameMsg(socket, 4, buildRaceProto(rt));
      sendGameMsg(socket, Logic.ERequestTypes.ESC_BoutOpr, Logic.SC_BoutOpr.encode({ boutOpr: req.boutOpr }).finish());
      return;
    }
    // Individual bouts can belong to the same race. Only settle the final result.
    if (req.boutOpr === op.E_BOUT_END) {
      sendBout(socket, req.boutOpr, {WinChair: req.param2});
      return;
    }
    if (mpo && (early || req.boutOpr === op.E_RACE_END)) {
      if (run?.phase === "advanced" && !early) {
        sendBout(socket, op.E_RACE_END, {WinChair: run.lastWinner, param1: run.remaining});
        return;
      }
      if (run?.phase !== "playing") return;
      // RaceEnd carries the last bout winner first and the stage winner second.
      if (!early && req.param2 === 0 && run.remaining > 3) {
        run.phase = "advanced";
        run.lastWinner = req.param1;
        savePlayerState();
        sendBout(socket, op.E_RACE_END, {WinChair: req.param1, param1: run.remaining});
        return;
      }
      clearSurvival(socket);
      delete playerState.survival;
    }
    if (early || req.boutOpr === op.E_RACE_END) {
      if (!mpo && Number(req.RaceID)) {
        const key = rt + ":" + req.RaceID;
        const recent = playerState.profile.settledRaces ??= [];
        if (recent.includes(key)) {
          sendBout(socket,op.E_RACE_END,{WinChair:req.param1 || 0});
          return;
        }
        recent.push(key);
        if (recent.length > 100) recent.shift();
      }
      const won = mpo ? !early && req.param2 === 0 : (req.param1 || 0) === 0;
      const tier = run && survivalRewards.get(run.level)?.find(row =>
        row.minParam <= run.step && run.step <= row.maxParam);
      const rewardRows = mpo
        ? [...((won ? tier?.WinReward : tier?.LoseReward) ?? [])]
        : [{ ID: 1227894833, Num: 500 }];
      if (rt === 5) rewardRows.push({ ID: 1279481168, Num: 1 }); // Championship cup
      if (playerState.id !== progression.OWNER_ID) rewardRows.push({ID:1227894837, Num:won ? 15 : 5});
      const { directInfos, boxList } = grantRewardsList(progression.raceRewards(playerState,rewardRows));
      const rh = playerState.raceHistory.get(rt) || { Win: 0, Lose: 0, Tied: 0, StreakWinning: 0, MaxStreakWinning: 0, RaceScore: 1000, BigWin: 0, MaxScore: 1000, LeagueIndex: 1 };
      if (run?.remaining === 3) rh.FinalRace = (rh.FinalRace || 0) + 1;
      if (won) {
        rh.Win = (rh.Win || 0) + 1;
        rh.BigWin = (rh.BigWin || 0) + 1;
        rh.StreakWinning = (rh.StreakWinning || 0) + 1;
        rh.MaxStreakWinning = Math.max(rh.MaxStreakWinning || 0, rh.StreakWinning);
        rh.RaceScore = (rh.RaceScore || 1000) + 25;
        rh.MaxScore = Math.max(rh.MaxScore || 1000, rh.RaceScore);
      } else {
        rh.Lose = (rh.Lose || 0) + 1;
        rh.StreakWinning = 0;
      }
      playerState.raceHistory.set(rt, rh);
      playerState.profile.dailyGames = (playerState.profile.dailyGames||0)+1;
      progression.progress(playerState,0,1,rt);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_BoutOpr,
        Logic.SC_BoutOpr.encode({
          boutOpr: early ? op.E_RACE_END : req.boutOpr,
          WinChair: early ? req.param2 : req.param1 || 0,
          // Only a simulated bracket is available. Use the last place in
          // each eliminated group until individual placement is tracked.
          param1: run ? (won ? 1 : run.remaining) : undefined,
          param3: won ? 25 : 0,
          RaceReward: early || req.boutOpr === 14 ? { GetItemFrom: 2, Items: { ItemInfos: directInfos }, BoxList: boxList } : undefined,
        }).finish()
      );
      return;
    }
    if (req.boutOpr === 4) {
      const match = activePvpMatches.get(socket);
      const ack = Logic.SC_BoutOpr.encode({ boutOpr: 4, param1: req.param1 || 0, param2: req.param2 || 0 }).finish();
      if (match && !match.opponentSocket.destroyed) sendGameMsg(match.opponentSocket, Logic.ERequestTypes.ESC_BoutOpr, ack);
      sendGameMsg(socket, Logic.ERequestTypes.ESC_BoutOpr, ack);
      return;
    }
    if (req.boutOpr === 1) {
      activePvpMatches.delete(socket);
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_BoutOpr, Logic.SC_BoutOpr.encode({ boutOpr: req.boutOpr, param1: req.param1 || 0, param2: req.param2 || 0 }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_ShopOpr) {
    const req = Logic.CS_ShopOpr.decode(body);
    console.log("[WS] ShopOpr:", JSON.stringify(req));
    const item = shopItemById.get(req.goodsID);
    const num = Object.hasOwn(req,"goodsNum") ? req.goodsNum : 1;
    const purchase = shop.purchase(playerState,item,req.costType,num,freeMoney);
    if (typeof purchase === "number") {
      sendGameMsg(socket,Logic.ERequestTypes.ESC_ShopOpr,
        Logic.SC_ShopOpr.encode({shopOprRet:purchase,param1:req.costType}).finish());
      return;
    }
    const totalCost = purchase.cost;
    if (req.costType === 1 && !freeMoney) recordGoldSpent(totalCost);

    const {directInfos,boxList} = grantRewardsList(item.ItemList,num);
    console.log(`[WS] ShopOpr OK: good=${item.Id} x${num} cost=${totalCost}(type=${req.costType}) -> gold=${playerState.gold} diamond=${playerState.diamond} tickets=${playerState.defaultItems.get(5000)}`);
    progression.progress(playerState,19,num);
    savePlayerState();
    sendGameMsg(socket, 1, encodeCurrentPlayerData());
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_GetItems,
      Logic.SC_GetItems.encode({
        GetItemFrom: 4, // GIF_SHOP
        KeyParam: item.Id,
        Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
        BoxList: boxList,
      }).finish()
    );
    sendGameMsg(socket, Logic.ERequestTypes.ESC_ShopOpr, Logic.SC_ShopOpr.encode({ shopOprRet: 6, param1: item.Id, param2: num }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_Lottery) {
    const req = Logic.CS_Lottery.decode(body);
    console.log("[WS] Lottery:", JSON.stringify(req));
    const pool = lotteryById.get(req.lotteryId);
    if (!pool) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_Lottery, Logic.SC_Lottery.encode({ code: 2 }).finish());
      return;
    }
    const times = req.times;
    const rejectDraw = code => sendGameMsg(socket, Logic.ERequestTypes.ESC_Lottery,
      Logic.SC_Lottery.encode({code}).finish());
    if (times < 1 || times > 10) return rejectDraw(Logic.LotteryType.LotteryParamError);
    const prior = playerState.lotteries.get(pool.LotteryId);
    if (pool.MaxAllowanceNum && pool.LostPoolAfterMax && prior?.Allowance >= pool.MaxAllowanceNum)
      return rejectDraw(Logic.LotteryType.LotteryAllowanceMax);
    const costId = pool.Cost?.ID || 5000;
    const totalCost = (pool.Cost?.Num || 1) * times;
    if (Object.hasOwn(req,"hasCost") && req.hasCost !== (playerState.costRecord.get(costId) || 0))
      return rejectDraw(Logic.LotteryType.LotteryRepeated);

    if (costId === 1227894833) {
      if (!freeMoney && playerState.gold < totalCost) {
        sendGameMsg(socket, Logic.ERequestTypes.ESC_Lottery, Logic.SC_Lottery.encode({ code: 5 }).finish());
        return;
      }
      if (!freeMoney) playerState.gold -= totalCost;
    } else {
      const have = playerState.defaultItems.get(costId) || playerState.currency.get(costId) || 0;
      if (have < totalCost) {
        sendGameMsg(socket, Logic.ERequestTypes.ESC_Lottery, Logic.SC_Lottery.encode({ code: 5 }).finish());
        return;
      }
      if (playerState.defaultItems.has(costId) || costId === 5000) playerState.defaultItems.set(costId, have - totalCost);
      else playerState.currency.set(costId, have - totalCost);
    }

    if (!freeMoney && costId === 1227894833) recordGoldSpent(totalCost);
    progression.progress(playerState,9,times);
    playerState.costRecord.set(costId, (playerState.costRecord.get(costId) || 0) + totalCost);
    if (!playerState.lotteries.has(pool.LotteryId)) {
      playerState.lotteries.set(pool.LotteryId, { Allowance: 0, rarityTimes: new Map() });
    }
    const lst = playerState.lotteries.get(pool.LotteryId);

    const boxList = [];
    for (let t = 0; t < times; t++) {
      const leaves = lottery.draw(pool,lst,openBoxLeaves,id=>itemById.get(id)?.rarity);
      for (const lf of leaves) grantItem(lf.ID, lf.Num);
      boxList.push({ BoxId: pool.PoolBoxId, ItemInfos: leaves });
    }

    console.log(`[WS] Lottery OK: pool=${pool.LotteryId} x${times} -> rewards=${JSON.stringify(boxList.map((b) => b.ItemInfos))} gold=${playerState.gold} tickets=${playerState.defaultItems.get(5000)}`);
    savePlayerState();
    sendGameMsg(socket, 1, encodeCurrentPlayerData());
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_Lottery,
      Logic.SC_Lottery.encode({
        code: 1, // LotterySuccess
        rewards: {
          GetItemFrom: 29, // GIF_LOTTERY
          BoxList: boxList,
        },
      }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_OrderExchange) {
    const req = Logic.CS_OrderExchange.decode(body);
    console.log("[WS] OrderExchange:", JSON.stringify(req));
    const list = orderExchangeByType.get(req.type) || [];
    const total = list.length;
    if (!total) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_OrderExchange, Logic.SC_OrderExchange.encode({ code: 1 }).finish());
      return;
    }
    const claimed = playerState.orderExchange.get(req.type) || 0;
    if (req.idx !== claimed + 1) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_OrderExchange, Logic.SC_OrderExchange.encode({ code: 3 }).finish());
      return;
    }
    const r = ((req.idx - 1) % total) + 1;
    const cycle = Math.floor((req.idx - 1) / total);
    const lastRow = list.find((x) => x.Idx === total);
    const row = list.find((x) => x.Idx === r);
    if (!row || !lastRow) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_OrderExchange, Logic.SC_OrderExchange.encode({ code: 1 }).finish());
      return;
    }
    const need = (row.conditionValue?.[0] || 0) + cycle * (lastRow.conditionValue?.[0] || 0);
    const have = playerState.costRecord.get(row.subCondition) || 0;
    if (have < need) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_OrderExchange, Logic.SC_OrderExchange.encode({ code: 2 }).finish());
      return;
    }
    const { directInfos, boxList } = grantRewardsList(row.Rewards);
    playerState.orderExchange.set(req.type, req.idx);
    savePlayerState();
    sendGameMsg(socket, 1, encodeCurrentPlayerData());
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_OrderExchange,
      Logic.SC_OrderExchange.encode({
        code: 10, // OrderExchangeSuccess
        rewards: {
          GetItemFrom: 30,
          Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
          BoxList: boxList,
        },
      }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_ChapterOpr) {
    const req = Logic.CS_ChapterOpr.decode(body);
    console.log("[WS] ChapterOpr:", JSON.stringify(req));
    const stage = chapterByKey.get(req.ChapterKey);
    if (req.ChapterOpr === 3) {
      // ChapterBeginRace: consume 5 Mobility if available
      recoverEnergyAndKeys();
      if (!freeEnergy && (playerState.mobility || 0) >= 5) {
        playerState.mobility -= 5;
        savePlayerState();
        sendGameMsg(socket, 1, encodeCurrentPlayerData());
      }
      sendGameMsg(socket, 4, buildRaceProto(3, "Stage Guardian", buildStageOpponentParts(stage), stage?.toy1Level || 1));
    } else if (req.ChapterOpr === 1) {
      // Win
      const prev = playerState.chapterBattleResult.get(req.ChapterKey) || 0;
      const stars = Math.max(prev, req.Result || 1);
      playerState.chapterBattleResult.set(req.ChapterKey, stars);
      const rewardRows = [...(!prev && stage?.FirstRewards ? stage.FirstRewards : []), ...(stage?.Rewards || [{ ID: 1227894833, Num: 100 }])];
      if (!prev && stage && playerState.id !== progression.OWNER_ID) rewardRows.push({ID:1227894837, Num:10});
      const { directInfos, boxList } = grantRewardsList(rewardRows);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_GetItems,
        Logic.SC_GetItems.encode({
          GetItemFrom: 6,
          KeyParam: req.ChapterKey,
          Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
          BoxList: boxList,
        }).finish()
      );
    } else if (req.ChapterOpr === 2) {
      // ChapterReward
      playerState.chapterReward.set(req.ChapterKey, 1);
      const { directInfos, boxList } = grantRewardsList([
        { ID: 1227894833, Num: 500 },
        { ID: 1227894834, Num: 50 },
      ]);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_GetItems,
        Logic.SC_GetItems.encode({
          GetItemFrom: 7,
          KeyParam: req.ChapterKey,
          Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
          BoxList: boxList,
        }).finish()
      );
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_ChapterOpr, Logic.SC_ChapterOpr.encode({ ChapterOpr: req.ChapterOpr }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_ChapterPVE) {
    const req = Logic.CS_ChapterPVE.decode(body);
    console.log("[WS] ChapterPVE:", JSON.stringify(req));
    const nextStage = chapterPveByProcess.get((playerState.pveProcess || 0) + 1);
    if (req.Opr === 4) {
      // PVEBeginRace
      sendGameMsg(socket, 4, buildRaceProto(4, "Trial Challenger", buildStageOpponentParts(nextStage), nextStage?.toy1Level || 1));
    } else if (req.Opr === 5) {
      // PVEWin
      const cleared = Math.max(playerState.pveProcess || 0, req.Param1 || (playerState.pveProcess || 0) + 1);
      if (cleared > playerState.pveProcess && playerState.id !== progression.OWNER_ID) grantItem(1227894837,10);
      playerState.pveProcess = cleared;
      const stageRow = chapterPveByProcess.get(cleared) || nextStage;
      const { directInfos, boxList } = grantRewardsList([...(stageRow?.Rewards || []), { ID: 1227894833, Num: 500 }]);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_GetItems,
        Logic.SC_GetItems.encode({
          GetItemFrom: 8,
          KeyParam: cleared,
          Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
          BoxList: boxList,
        }).finish()
      );
    } else if ([2, 3, 7, 8, 9].includes(req.Opr)) {
      // Idle / Quick / Smash rewards
      const goldAmt = Math.max(200, ((playerState.pveProcess || 0) + 1) * 300);
      if (req.Opr === 8 || req.Opr === 9) playerState.pveDailySmashTimes = (playerState.pveDailySmashTimes || 0) + 1;
      playerState.pveLastCalcTime = Math.floor(Date.now() / 1000);
      const { directInfos, boxList } = grantRewardsList([
        { ID: 1227894833, Num: goldAmt },
        { ID: 2001, Num: 2 },
      ]);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_GetItems,
        Logic.SC_GetItems.encode({
          GetItemFrom: 9,
          Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
          BoxList: boxList,
        }).finish()
      );
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_ChapterPVE, Logic.SC_ChapterPVE.encode({ Opr: req.Opr }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_TaskOpr) {
    const req = Logic.CS_TaskOpr.decode(body);
    console.log("[WS] TaskOpr:", JSON.stringify(req));
    const task = taskById.get(req.TaskID);
    const ret = Logic.E_TaskOprRet;
    const eligible = task && (task.taskType !== 2 || playerState.taskProgress?.get(req.TaskID) >= task.maxProcess);
    if (eligible && !playerState.claimedTasks.has(req.TaskID)) {
      playerState.claimedTasks.set(req.TaskID, 1);
      const { directInfos, boxList } = grantRewardsList(task.RewardList);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_GetItems,
        Logic.SC_GetItems.encode({
          GetItemFrom: 10,
          KeyParam: req.TaskID,
          Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
          BoxList: boxList,
        }).finish()
      );
    }
    const code = !task ? ret.E_TASK_OPR_RET_INVALID_TASK : eligible
      ? ret.E_TASK_OPR_RET_GETREWARD_OK : ret.E_TASK_OPR_RET_ERROR_STATUS;
    sendGameMsg(socket, Logic.ERequestTypes.ESC_TaskOpr, Logic.SC_TaskOpr.encode({ TaskOprRet: code, TaskID: req.TaskID }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_TaskExchangeOpr) {
    const req = Logic.CS_TaskExchangeOpr.decode(body);
    console.log("[WS] TaskExchangeOpr:", JSON.stringify(req));
    const ex = taskExchangeByKey.get(req.ExchangeID);
    if (!ex) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_TaskExchangeOpr, Logic.SC_TaskExchangeOpr.encode({ TaskExchangeOpr: 0, ExchangeID: req.ExchangeID }).finish());
      return;
    }
    if (playerState.claimedExchanges.has(req.ExchangeID)) {
      // Retry after a lost reply or stale UI. Refresh flags before notifying
      // the screen, without another grant, reward popup or database write.
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(socket, Logic.ERequestTypes.ESC_TaskExchangeOpr, Logic.SC_TaskExchangeOpr.encode({
        TaskExchangeOpr: Logic.E_TaskExchangeOpr.TASK_EXCHANGE_OK, ExchangeID: req.ExchangeID,
      }).finish());
      return;
    }
    if (ex.condition === 9 && (playerState.defaultItems.get(ex.subCondition) ??
        playerState.currency.get(ex.subCondition) ?? 0) < ex.conditionValue[0]) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_TaskExchangeOpr, Logic.SC_TaskExchangeOpr.encode({
        TaskExchangeOpr: Logic.E_TaskExchangeOpr.TASK_EXCHANGE_ITEM_NOT_ENOUGH, ExchangeID: req.ExchangeID,
      }).finish());
      return;
    }
    playerState.claimedExchanges.set(req.ExchangeID, 1);
    const { directInfos, boxList } = grantRewardsList(ex.RewardList);
    savePlayerState();
    sendGameMsg(socket, 1, encodeCurrentPlayerData());
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_GetItems,
      Logic.SC_GetItems.encode({
        GetItemFrom: 11,
        KeyParam: req.ExchangeID,
        Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
        BoxList: boxList,
      }).finish()
    );
    sendGameMsg(socket, Logic.ERequestTypes.ESC_TaskExchangeOpr, Logic.SC_TaskExchangeOpr.encode({ TaskExchangeOpr: 3, ExchangeID: req.ExchangeID }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_DailyReward) {
    const req = Logic.CS_DailyReward.decode(body);
    console.log("[WS] DailyReward:", JSON.stringify(req));
    if (!playerState.dailyRewardDays.has(req.dayIdx)) {
      playerState.dailyRewardDays.set(req.dayIdx, 1);
      const { directInfos, boxList } = grantRewardsList([
        { ID: 1227894833, Num: 1000 },
        { ID: 1227894834, Num: 100 },
      ]);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_GetItems,
        Logic.SC_GetItems.encode({
          GetItemFrom: 12,
          KeyParam: req.dayIdx,
          Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
          BoxList: boxList,
        }).finish()
      );
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_DailyReward, Logic.SC_DailyReward.encode({ code: 1 }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_AchievementOpr) {
    const {AchieveID} = Logic.CS_AchievementOpr.decode(body);
    const rewards = achievements.claim(playerState,AchieveID);
    if (rewards) {
      const {directInfos,boxList} = grantRewardsList(rewards);
      if (rewards.length) savePlayerState();
      sendGameMsg(socket,1,encodeCurrentPlayerData());
      if (rewards.length) sendGameMsg(socket,Logic.ERequestTypes.ESC_GetItems,Logic.SC_GetItems.encode({
        GetItemFrom:Logic.GetItemFrom.GIF_TASK,KeyParam:AchieveID,
        Items:{ItemInfos:directInfos},BoxList:boxList
      }).finish());
    }
    sendGameMsg(socket,Logic.ERequestTypes.ESC_AchievementOpr,
      Logic.SC_AchievementOpr.encode({code:rewards ? 0 : 1}).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_ChampLoad) {
    const req = Logic.CS_ChampLoad.decode(body);
    console.log("[WS] ChampLoad:", JSON.stringify(req));
    const current = playerState.raceHistory.get(5);
    const previous = playerState.profile.previousChampionship;
    const users = req.index === current.LeagueIndex && req.lv === current.RaceScore
      ? championship.standings(playerState,current.RaceScore,current.Win)
      : previous && req.index === previous.index && req.lv === previous.level
        ? championship.standings(playerState,previous.level,previous.mask) : [];
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_ChampLoad,
      Logic.SC_ChampLoad.encode({ index: req.index || 0, lv: req.lv || 1, users }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_FilterMembers) {
    const req = Logic.CS_FilterMembers.decode(body);
    console.log("[WS] FilterMembers:", JSON.stringify(req));
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_FilterMembers,
      Logic.SC_FilterMembers.encode({
        code: 200,
        ids: ["30000", "30001", "30002", "30003", "30004"],
      }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_MarkMember) {
    const req = Logic.CS_MarkMember.decode(body);
    console.log("[WS] MarkMember:", JSON.stringify(req));
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_MarkMember,
      Logic.SC_MarkMember.encode({ code: 200 }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_LockBattleInfo) {
    const req = Logic.CS_LockBattleInfo.decode(body);
    console.log("[WS] LockBattleInfo:", JSON.stringify(req));
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_LockBattleInfo,
      Logic.SC_LockBattleInfo.encode({ battle: req.battle || 1, code: 200 }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_RogueLikeEnterMap) {
    const req = Logic.CS_RogueLikeEnterMap.decode(body);
    console.log("[WS] RogueLikeEnterMap:", JSON.stringify(req));
    recoverEnergyAndKeys();
    const em = req.EnterMap || {};
    const chId = em.ChapterId || 0;
    const chLv = em.ChapterLevel || 1;
    const active = playerState.rogueMap;
    if (active?.Version && active.ChapterId === chId && active.ChapterLevel === chLv &&
      active.MapId === (em.mapId || 0)) {
      // Resume the saved seed and nodes without spending another key.
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(socket, 5, encodeRogueLikeInfo());
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 10, chapterId: chId }).finish());
      return;
    }
    const chMeta = rogueChapters.find((c) => c.ChapterId === chId && c.ChapterLevel === chLv);
    const costKey = freeEnergy ? 0 : em.costKey ?? chMeta?.CostKeyNum ?? 1;
    if ((playerState.rogueKeyNum || 0) < costKey) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 18, chapterId: chId }).finish());
      return;
    }
    if (playerState.rogueKeyNum >= 5 && costKey > 0) {
      playerState.rogueForgeTime = Math.floor(Date.now() / 1000) - 1514764800;
    }
    playerState.rogueKeyNum -= costKey;
    playerState.rogueEnterMapNum = (playerState.rogueEnterMapNum || 0) + 1;
    // The client also uses Version as a timestamp. Distinguish rapid restarts
    // so a delayed give-up from the last run cannot erase the next one.
    playerState.lastAdventureVersion = Math.max(
      Math.floor(Date.now() / 1000) - 1514736000,
      (playerState.lastAdventureVersion || active?.Version || 0) + 1
    );
    playerState.rogueMap = {
      Version: playerState.lastAdventureVersion,
      ChapterId: chId,
      ChapterLevel: chLv,
      RandomSeed: em.Seed ?? 1,
      MapId: em.mapId || 0,
      PlayerStatus: buildRoguePlayerStatus(em.InitToyTops || [], em.InitNode?.Location || 0),
      Nodes: em.InitNode ? [{ idx: em.InitNode.Location, val: { Status: 3, Event: toRogueLikeEventProto(em.InitNode.Event) } }] : [],
    };
    progression.progress(playerState,30);
    savePlayerState();
    sendGameMsg(socket, 1, encodeCurrentPlayerData());
    sendGameMsg(socket, 5, encodeRogueLikeInfo());
    sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 10, chapterId: chId }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_RogueLikeEnterNode) {
    const req = Logic.CS_RogueLikeEnterNode.decode(body);
    const newNode = req.EnterNode?.NewNode;
    const loc = newNode?.Location || 0;
    const map = playerState.rogueMap;
    if (!map?.Version || map.ChapterId !== req.chapterId ||
      (req.RogueLikeVersion && req.RogueLikeVersion !== map.Version)) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 21, chapterId: req.chapterId }).finish());
      return;
    }
    console.log("[WS] RogueLikeEnterNode: chapterId=", req.chapterId, "loc=", loc);
    if (newNode && playerState.rogueMap) {
      const nodes = playerState.rogueMap.Nodes || [];
      const idx = nodes.findIndex((n) => n.idx === loc);
      const entry = { idx: loc, val: { Status: 1, Event: toRogueLikeEventProto(newNode.Event) } };
      if (idx < 0) nodes.push(entry);
      else if (nodes[idx].val.Status === 1 && newNode.Event) nodes[idx] = entry;
      playerState.rogueMap.Nodes = nodes;
      if (playerState.rogueMap.PlayerStatus) playerState.rogueMap.PlayerStatus.Location = loc;
      savePlayerState();
      sendGameMsg(socket, 5, encodeRogueLikeInfo());
    }
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_RogueLikeRet,
      Logic.SC_RogueLikeRet.encode({ code: 20, chapterId: req.chapterId, Location: loc }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_RogueLikeMiscOpr) {
    const req = Logic.CS_RogueLikeMiscOpr.decode(body);
    console.log("[WS] RogueLikeMiscOpr:", JSON.stringify(req));
    const opr = req.MiscOpr?.OprType;
    if (opr === 1) {
      // RL_MiscOpr_ExchangeKey
      const bought = playerState.rogueDailyBuyKeyTimes || 0;
      const cost = Math.pow(2, Math.floor(bought / 4)) * 50;
      if (!freeMoney && playerState.diamond < cost) {
        sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 52 }).finish());
        return;
      }
      if (!freeMoney) playerState.diamond -= cost;
      playerState.rogueKeyNum = (playerState.rogueKeyNum || 0) + 1;
      playerState.rogueDailyBuyKeyTimes = bought + 1;
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 50 }).finish());
      return;
    }
    if (opr === 13) {
      // RL_MiscOpr_ExchangeKey_ByAD
      playerState.rogueKeyNum = (playerState.rogueKeyNum || 0) + 1;
      playerState.exchangeKeyByADTimes = 1;
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 50 }).finish());
      return;
    }
    if (opr === 2) {
      // RL_MiscOpr_GiveUpMap
      const map = playerState.rogueMap;
      if (map?.Version && (map.ChapterId !== req.chapterId ||
        (req.RogueLikeVersion && req.RogueLikeVersion !== map.Version))) {
        sendGameMsg(socket, 5, encodeRogueLikeInfo());
        sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 32, chapterId: req.chapterId }).finish());
        return;
      }
      console.log(`[WS] RogueLike give-up: ch=${map?.ChapterId} version=${map?.Version} loc=${map?.PlayerStatus?.Location}`);
      playerState.rogueMap = {
        Version: 0,
        ChapterId: 0,
        ChapterLevel: 0,
        RandomSeed: 0,
        MapId: 0,
        Nodes: [],
        PlayerStatus: { ToyTops: [] },
      };
      savePlayerState();
      sendGameMsg(socket, 5, encodeRogueLikeInfo());
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 60, chapterId: req.chapterId }).finish());
      return;
    }
    if (opr === 3) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 61, chapterId: req.chapterId }).finish());
      return;
    }
    if (opr === 7) {
      if (!freeMoney && playerState.diamond < 20) {
        sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 62, chapterId: req.chapterId }).finish());
        return;
      }
      if (!freeMoney) playerState.diamond -= 20;
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 63, chapterId: req.chapterId }).finish());
      return;
    }
    if (opr === 8) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 64, chapterId: req.chapterId }).finish());
      return;
    }
    if (opr === 9) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 65, chapterId: req.chapterId }).finish());
      return;
    }
    if (opr === 10) {
      const { directInfos, boxList } = grantRewardsList([{ ID: 1227894833, Num: 500 }, { ID: 1244672816, Num: 100 }]);
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_RogueLikeRet,
        Logic.SC_RogueLikeRet.encode({
          code: 66,
          chapterId: req.chapterId,
          Rewards: { GetItemFrom: 15, Items: directInfos.length ? { ItemInfos: directInfos } : undefined, BoxList: boxList },
        }).finish()
      );
      return;
    }
    if (opr === 11) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 70, chapterId: req.chapterId }).finish());
      return;
    }
    if (opr === 12) {
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 71, chapterId: req.chapterId }).finish());
      return;
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({ code: 0, chapterId: req.chapterId }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_RogueLikeTrigger) {
    const req = Logic.CS_RogueLikeTrigger.decode(body);
    const trig = req.TriggerNodeOnce || {};
    const curNode = trig.CurNode;
    const loc = curNode?.Location || 0;
    const nodes = playerState.rogueMap?.Nodes || [];
    const existing = nodes.find((n) => n.idx === loc);
    const prevStatus = existing?.val?.Status ?? 1;
    const exports = curNode?.Event?.LocationExports || [];
    const eventId = curNode?.Event?.EventId || existing?.val?.Event?.EventId;
    const eventMeta = rogueEventById.get(eventId);
    const battle = eventMeta?.EventType >= 1 && eventMeta.EventType <= 4;
    const station = eventMeta?.EventType === 7;
    const pending = existing?.val?.Event?.LocationExports || [];
    const duplicate = (battle || station) && Boolean(curNode?.Event) && (prevStatus === 3 ||
      (prevStatus === 2 && pending.length === exports.length &&
        pending.every((item, i) => item.val === exports[i])));
    const isFinalBoss = eventMeta?.EventType === 5;
    // TriggerAllNode reports exploration progress. Only the chapter's boss
    // ends a regular run. Keep the legacy fallback for the prologue.
    const clearMap = Boolean(curNode?.Event) && (req.chapterId === -1
      ? isFinalBoss || (!battle && trig.TriggerAllNode === 1)
      : isFinalBoss && eventMeta.BelongChapter === req.chapterId);
    const statusOnly = !curNode?.Event;
    if (!curNode || (statusOnly && !existing) || !playerState.rogueMap?.Version || req.chapterId !== playerState.rogueMap.ChapterId ||
      (req.RogueLikeVersion && req.RogueLikeVersion !== playerState.rogueMap.Version) ||
      duplicate) {
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(socket, 5, encodeRogueLikeInfo());
      sendGameMsg(socket, Logic.ERequestTypes.ESC_RogueLikeRet, Logic.SC_RogueLikeRet.encode({
        code: duplicate ? 33 : 32, chapterId: req.chapterId, Location: loc,
      }).finish());
      return;
    }
    const nextStatus = statusOnly ? prevStatus :
      prevStatus === 1 && exports.length >= 3 && !clearMap ? 2 : 3;

    console.log(`[WS] RogueLikeTrigger: ch=${req.chapterId} loc=${loc} prev=${prevStatus}->${nextStatus} exports=${exports.length} all=${trig.TriggerAllNode} event=${eventId} version=${playerState.rogueMap.Version} clear=${clearMap}`);

    if (playerState.rogueMap) {
      if (!playerState.rogueMap.PlayerStatus?.ToyTops?.length) {
        playerState.rogueMap.PlayerStatus = buildRoguePlayerStatus(trig.NowToyTops || [], loc);
      } else {
        playerState.rogueMap.PlayerStatus.Location = loc;
        if (trig.NowToyTops?.length) {
          playerState.rogueMap.PlayerStatus.ToyTops.forEach((entry, i) => {
            if (trig.NowToyTops[i] && entry.val) {
              entry.val.HP = trig.NowToyTops[i].hp;
            }
          });
        }
      }
      if (station && !statusOnly && nextStatus === 3) {
        // Repair stations send a selected top's module separately from team exports.
        const allowed = new Set((eventMeta.ExportIdArray || []).map(id => rogueExportByKey.get(id))
          .filter(row => row?.RewardType === 2).map(row => row.ExportItemId));
        const tops = playerState.rogueMap.PlayerStatus.ToyTops;
        for (const [i, top] of (trig.NowToyTops || []).entries()) {
          const id = top.Buffs?.find(value => allowed.has(value));
          if (!id || !tops[i]?.val) continue;
          const buffs = tops[i].val.Buffs ??= [];
          const previous = buffs.find(buff => buff.idx === id);
          if (previous) previous.val++;
          else buffs.push({ idx: id, val: 1 });
          break;
        }
      }
      if (!statusOnly) {
        const idx = nodes.findIndex((n) => n.idx === loc);
        const event = toRogueLikeEventProto(curNode.Event);
        if (event && !event.EventId && eventId) event.EventId = eventId;
        const updatedNode = { idx: loc, val: { Status: nextStatus, Event: event } };
        if (idx >= 0) nodes[idx] = updatedNode;
        else nodes.push(updatedNode);
        playerState.rogueMap.Nodes = nodes;
        if (nextStatus === 3) restoreAdventureModules(playerState.rogueMap);
      }
    }

    const rewards = statusOnly ? [] : nextStatus === 2
      ? [{ ID: 1227894833, Num: 150 }, { ID: 1129656369, Num: 30 }]
      : [{ ID: 1227894833, Num: 100 }, { ID: 1129656369, Num: 25 }];

    let lv1Score = 0;
    let lv2Score = 0;
    let bossScore = 0;
    // Resolve the drops already recorded on entry. Only settle matching
    // chapter and difficulty rows once the encounter has actually ended.
    if (!statusOnly && nextStatus === 3 && (battle || isFinalBoss)) {
      if (prevStatus !== 3 && playerState.id !== progression.OWNER_ID) rewards.push({ID:1227894837,Num:10});
      const map = playerState.rogueMap;
      const offered = pending.map(choice => choice.val);
      for (const key of exports) {
        const index = offered.indexOf(key);
        if (index < 0) continue;
        offered.splice(index, 1);
        const row = rogueExportByKey.get(key);
        if (row?.RewardType !== 1 || row.EventType !== eventMeta.EventType ||
          row.BelongChapter !== map.ChapterId || !row.ChapterLevel?.includes(map.ChapterLevel)) continue;
        if (row.ExportItemId && row.ExportNum > 0) rewards.push({ ID: row.ExportItemId, Num: row.ExportNum });
      }
    }
    if (!statusOnly && nextStatus === 3) {
      const chId = playerState.rogueMap?.ChapterId || req.chapterId || 0;
      const tasks = rogueExploreTasksByChapter.get(chId) || [];
      const evTypeName = eventMeta ? ROGUE_EVENT_TYPE_NAME[eventMeta.EventType] || "" : "";
      const completedCount = (playerState.rogueMap?.Nodes || []).filter((n) => n.val?.Status === 3).length;
      const exploreRewards = [];
      for (const task of tasks) {
        if (playerState.rogueExploreDone.has(task.TaskId)) continue;
        let prog = playerState.rogueExploreProg.get(task.TaskId) || 0;
        let matched = false;
        if (task.Condition === 1 && curNode?.Event?.EventId && String(curNode.Event.EventId) === task.SubCondition) {
          prog += 1;
          matched = true;
        } else if (task.Condition === 2 && evTypeName && evTypeName === task.SubCondition) {
          prog += 1;
          matched = true;
        } else if (task.Condition === 3 && /^G\d+$/.test(task.SubCondition)) {
          const targetIdx = parseInt(task.SubCondition.slice(1), 10);
          if (completedCount >= targetIdx) {
            prog = task.MaxProcess;
            matched = true;
          }
        } else if (task.Condition === 4 && completedCount > prog) {
          prog = completedCount;
          matched = true;
        } else if (task.Condition === 5 && clearMap && trig.TriggerAllNode === 1) {
          prog += 1;
          matched = true;
        }
        if (matched) {
          playerState.rogueExploreProg.set(task.TaskId, prog);
          if (prog >= (task.MaxProcess || 1)) {
            playerState.rogueExploreDone.add(task.TaskId);
            if (Array.isArray(task.Rewards)) exploreRewards.push(...task.Rewards);
          }
        }
      }
      if (exploreRewards.length) grantRewardsList(exploreRewards);
    }

    if (!statusOnly && nextStatus === 3 && prevStatus !== 3 && [1,2,5,8].includes(eventMeta?.EventType)) {
      progression.progress(playerState,({1:32,2:33,5:29,8:34})[eventMeta.EventType]);
    }
    if (clearMap && playerState.rogueMap?.ChapterId) {
      const clearedChId = playerState.rogueMap.ChapterId;
      const clearedChLv = playerState.rogueMap.ChapterLevel || 1;
      achievements.bossWin(playerState,clearedChId,clearedChLv);
      const prevCh = playerState.rogueLevelProcess.get(clearedChLv);
      playerState.rogueLevelProcess.set(
        clearedChLv,
        prevCh === undefined ? clearedChId : Math.max(prevCh, clearedChId)
      );
      rewards.push({ ID: 1227894833, Num: 500 }, { ID: 1129656369, Num: 100 });
      lv1Score = 100;
      lv2Score = 100;
      bossScore = 300;
      playerState.rogueMap.ChapterId = 0;
      playerState.rogueMap.Nodes = [];
      playerState.rogueMap.Version = 0;
    }

    const { directInfos, boxList } = grantRewardsList(rewards);
    const rewardPayload = {
      GetItemFrom: 16, // GIF_ROGUE_LIKE_TRIGGER
      KeyParam: req.chapterId,
      Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
      BoxList: boxList,
    };
    savePlayerState();
    sendGameMsg(socket, 1, encodeCurrentPlayerData());
    sendGameMsg(socket, 5, encodeRogueLikeInfo());
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_RogueLikeRet,
      Logic.SC_RogueLikeRet.encode({
        code: 31, // TriggerSuccess
        chapterId: req.chapterId,
        Location: loc,
        Lv1Score: lv1Score,
        Lv2Score: lv2Score,
        BossScore: bossScore,
        PartScoreRatio: 100,
        Rewards: rewardPayload,
      }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_LevelUpKern) {
    const req = Logic.CS_LevelUpKern.decode(body);
    sendGameMsg(socket, Logic.ERequestTypes.ESC_KernOprRet, Logic.SC_KernOprRet.encode({ oprRet: 10, OprKernIdx: req.OprKernIdx }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_StarUpKern) {
    const req = Logic.CS_StarUpKern.decode(body);
    sendGameMsg(socket, Logic.ERequestTypes.ESC_KernOprRet, Logic.SC_KernOprRet.encode({ oprRet: 20, OprKernIdx: req.OprKernIdx }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_EquipKern) {
    const req = Logic.CS_EquipKern.decode(body);
    sendGameMsg(socket, Logic.ERequestTypes.ESC_KernOprRet, Logic.SC_KernOprRet.encode({ oprRet: 30, OprKernIdx: req.OprKernIdx }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_BuildingOpr) {
    const req = Logic.CS_BuildingOpr.decode(body);
    console.log("[WS] BuildingOpr:", JSON.stringify(req));
    const bId = req.BuildingId || 1;
    const cur = playerState.buildings.get(bId) || { Level: 1, BlessPart: 2001 };
    let ret = 1;
    if (req.opr === 2 || req.opr === 6) {
      if (!freeMoney && playerState.gold >= 1000) {
        playerState.gold -= 1000;
        recordGoldSpent(1000);
      }
      cur.Level = (cur.Level || 1) + 1;
      playerState.buildings.set(bId, cur);
      ret = req.opr === 6 ? 6 : 2;
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
    } else if (req.opr === 3) {
      cur.BlessPart = req.param || cur.BlessPart;
      playerState.buildings.set(bId, cur);
      ret = 3;
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
    } else if (req.opr === 4) {
      achievements.add(playerState,"gymGold",500);
      playerState.buildingLastCalcTime = Math.floor(Date.now() / 1000);
      const { directInfos, boxList } = grantRewardsList([{ ID: 1227894833, Num: 500 }]);
      ret = 4;
      savePlayerState();
      sendGameMsg(socket, 1, encodeCurrentPlayerData());
      sendGameMsg(
        socket,
        Logic.ERequestTypes.ESC_GetItems,
        Logic.SC_GetItems.encode({
          GetItemFrom: 16,
          Items: directInfos.length ? { ItemInfos: directInfos } : undefined,
          BoxList: boxList,
        }).finish()
      );
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_BuildingOpr, Logic.SC_BuildingOpr.encode({ ret, param: bId }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_LuckyCard) {
    const req = Logic.CS_LuckyCard.decode(body);
    console.log("[WS] LuckyCard:", JSON.stringify(req));
    const card = luckyCards.find((c) => c.LuckyId === req.currentCardId) || luckyCards[0];
    let code = 1;
    if (req.pickedChanceId) {
      code = 17; // LuckyCardPickSuccess
    } else if (req.loc != null && req.loc > 0) {
      const boxId = card?.PoorBoxId || card?.LuckyBoxId;
      if (boxId && chanceByBox.has(boxId)) {
        const leaves = openBoxLeaves(boxId);
        for (const lf of leaves) grantItem(lf.ID, lf.Num);
        savePlayerState();
        sendGameMsg(socket, 1, encodeCurrentPlayerData());
        sendGameMsg(
          socket,
          Logic.ERequestTypes.ESC_GetItems,
          Logic.SC_GetItems.encode({ GetItemFrom: 31, BoxList: [{ BoxId: boxId, ItemInfos: leaves }] }).finish()
        );
      }
      code = 10; // LuckyCardUnlockSuccess
    } else if (req.getWaitRewards) {
      code = 10;
    }
    sendGameMsg(socket, Logic.ERequestTypes.ESC_LuckyCard, Logic.SC_LuckyCard.encode({ code }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_QueryDisPlayInfo) {
    const req = Logic.CS_QueryDisPlayInfo.decode(body);
    const reqIds = (req.ids && req.ids.length ? req.ids : [30000, 30001, 30002, 30003, 30004]).map((v) => Number(v));
    const DisplayInfos = reqIds.map((id, idx) => {
      if (id !== playerState.id) return {
        Id:id, NickName:`Challenger ${idx + 1}`, Exp:1000 + (9 - idx)*100, HeadIcon:"", HeadFrame:0
      };
      // Championship computes all three displayed levels from these flat parts.
      const team = buildPlayerRaceEntry(playerState,0).val;
      return {
        Id:id, NickName:playerState.nickName, Exp:playerState.exp,
        HeadIcon:playerState.profile.HeadIcon || "", HeadFrame:playerState.profile.HeadFrame || 0,
        MainTop:team.MainTop, Emitter:team.Emitter, CurEmitterStar:team.EmitterStar,
        ToytopPartNum:team.ToyTopList.length,
        ToytopPart:team.ToyTopList.map(({idx,val})=>({idx,...val,
          CurSkin:getPartMapForId(idx)?.get(idx)?.CurSkin || 0}))
      };
    });
    sendGameMsg(
      socket,
      Logic.ERequestTypes.ESC_QueryDisPlayInfo,
      Logic.SC_QueryDisPlayInfo.encode({
        QueryType: req.QueryType || 0,
        DisplayInfos,
        ids: reqIds,
      }).finish()
    );
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_GuessOpr) {
    sendGameMsg(socket, Logic.ERequestTypes.ESC_GuessOpr, Logic.SC_GuessOpr.encode({}).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_GlobalTask) {
    sendGameMsg(socket, Logic.ERequestTypes.ESC_GlobalTask, Logic.SC_GlobalTask.encode({ code: 1 }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_FilterClub) {
    sendGameMsg(socket, Logic.ERequestTypes.ESC_FilterClub, Logic.SC_FilterClub.encode({ code: 200, total: 0 }).finish());
    return;
  }

  if (protoId === Logic.ERequestTypes.ECS_GlobalAllTaskDetail) {
    sendGameMsg(socket, Logic.ERequestTypes.ESC_GlobalAllTaskDetail, Logic.SC_GlobalAllTaskDetail.encode({}).finish());
    return;
  }
  lastUnhandledProto = protoId;
}

async function start() {
  if (store) await loadCheckpoint(10001);
  httpServer.listen(HTTP_PORT, "0.0.0.0", () => {
    console.log(`Spiral Warrior HTTP${SINGLE_PORT ? "+WS" : ""} server listening on http://0.0.0.0:${HTTP_PORT} (unlimited=${UNLIMITED_CURRENCY})`);
  });

  if (!SINGLE_PORT) {
    wsHttpServer.listen(WS_PORT, "0.0.0.0", () => {
      console.log(`Spiral Warrior WS server listening on ws://0.0.0.0:${WS_PORT}`);
    });
  }
}
module.exports = {rewardBoxDrops,createDefaultPlayerState, serializePlayerState, deserializePlayerState};
if (require.main === module) start().catch(err => {
  console.error("[SAVE] Startup failed",err.code || err.name);
  process.exit(1);
});
