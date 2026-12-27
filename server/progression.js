"use strict";

const catalog = require("./data/Item.json").Items.filter((i) => !i.Delete);
const levels = new Map(require("./data/LevelOpen.json").Items.map((l) => [l.Id, l]));
const tasks = new Map(require("./data/TaskData.json").Items.map((t) => [t.TaskID, t]));
const parts = new Map(require("./data/TopPartData.json").Items.map((p) => [p.Id, p]));
const upgrades = new Map(require("./data/ItemUpgrade.json").Items.map((u) => [u.UpgradeKey, u]));
// From the supplied client's EmitterUpgrade, KernData and RangeData (type 5) tables.
const caps = require("./data/EquipmentCaps.json");
const slots = ["topParts", "midParts", "botParts"];
const cosmeticFields = new Map([
  [9, "HeadIcons"],
  [10, "TrySkin"],
  [11, "Emitters"],
  [18, "Expressions"],
  [26, "HeadFrames"],
  [27, "Scenes"],
]);
const ordinary = new Set([5, 6, 13, 19, 20, 21, 22, 23, 28, 29, 36, 37, 38]);
const currencies = catalog.filter((i) => i.itemType === 25).map((i) => i.ItemId);
const byId = new Map(catalog.map((i) => [i.ItemId, i]));
const unlimited = process.env.UNLIMITED_CURRENCY !== "0";
const grantAll = process.env.GRANT_ALL_ITEMS !== "0";
const maxEquipment = process.env.MAX_EQUIPMENT !== "0";
const OWNER_ID = 10001;
const GOLD = 1227894833;

function raceGold(s, now = Date.now()) {
  const day = Math.floor(now / 86400000);
  const limit = s.id === OWNER_ID && unlimited ? 99999999 :
    levels.get(s.level)?.ObtainLimitedItems?.find(item => item.ID === GOLD)?.Num;
  const earned = s.profile?.raceGoldDay === day ? s.profile.raceGold || 0 : 0;
  return {day, limit, earned};
}

function raceRewards(s, rewards, now = Date.now()) {
  const {day,limit,earned} = raceGold(s,now);
  let total = earned;
  const result = [];
  for (const item of rewards) {
    if (item.ID !== GOLD) {
      result.push(item);
      continue;
    }
    const amount = Math.min(item.Num,limit-total);
    // Never pass a zero quantity to the reward helper, which defaults to one.
    if (amount > 0) {
      total += amount;
      result.push({...item,Num:amount});
    }
  }
  s.profile ??= {};
  s.profile.raceGoldDay = day;
  s.profile.raceGold = total;
  return result;
}

function starter(s) {
  if (s.id === OWNER_ID) return s;
  s.level = 1;
  s.exp = s.gold = s.diamond = s.guideStep = 0;
  s.currency.clear();
  s.defaultItems = new Map([[1396846640, 1]]);
  s.profile = {starterVersion: 1};
  const team = s.lineups.get(1).ToyTops;
  for (const [i, key] of ["Top","Mid","Bot"].entries()) {
    s[slots[i]] = new Map(team.map(({val}) => [val[key], {Level:1, Piece:0}]));
  }
  s.buildingLastCalcTime = s.pveLastCalcTime = s.mobilityLastTime;
  return s;
}
// Android reads BaseInfo.MythPartNum for every rarity-five part.
const AMBER = 1297699912;
function ascended(id) {
  return byId.get(id)?.rarity === 5 && slots[byId.get(id).itemType] !== undefined;
}
function pieces(s,id,part) {
  return ascended(id) ? (s.defaultItems.get(AMBER) || 0) : (part.Piece || 0);
}
function changePieces(s,id,part,delta) {
  const next = pieces(s,id,part) + delta;
  if (ascended(id)) s.defaultItems.set(AMBER,next);
  else part.Piece = next;
}
function grantPart(s,map,id,count) {
  if (!map.has(id)) {
    map.set(id,{Level:partStart(id),Piece:0});
    count--;
  }
  if (count > 0) changePieces(s,id,map.get(id),count);
}

function partStart(id) {
  return upgrades.get(byId.get(id)?.upgradekey)?.initLevel || 1;
}
function partCap(id) {
  return upgrades.get(byId.get(id)?.upgradekey)?.maxLevel;
}
function partCost(id, level) {
  return upgrades.get(byId.get(id)?.upgradekey)?.["Level"+level];
}

function maximizeEquipment(s) {
  s.emitterStars = { ...s.emitterStars, ...caps.emitterStars };
  s.kerns ??= [];
  let last = Math.max(0, ...s.kerns.map((entry) => entry.idx));
  for (const id of caps.kernIds) {
    if (!s.kerns.some((entry) => entry.val.KernId === id)) {
      s.kerns.push({ idx: ++last, val: { KernId: id, PartId: 0 } });
    }
  }
  for (const { val } of s.kerns) {
    val.Star = caps.kernStars;
    val.Exp = caps.kernExp;
  }
  // Existing Adventure saves snapshot equipped levels separately from the inventory.
  for (const top of s.rogueMap?.PlayerStatus?.ToyTops || []) {
    for (const part of top.val?.Parts || []) {
      const cap = partCap(part.idx);
      if (cap && part.val) part.val.Level = cap;
    }
  }
}
const raceMarks = { 3: 1, 5: 2, 100: 4, 7: 8 };

function refill(s) {
  if (s.id !== OWNER_ID || !unlimited) return;
  s.gold = Math.max(s.gold, 99999999);
  s.diamond = Math.max(s.diamond, 9999999);
  s.mobility = Math.max(s.mobility, 999);
  s.rogueKeyNum = Math.max(s.rogueKeyNum, 999);
  s.secretAreaKey = Math.max(s.secretAreaKey, 999);
  for (const id of [...currencies, 1227894835]) s.currency.set(id, Math.max(s.currency.get(id) || 0, 999999));
  for (const id of [5000, 1227895088]) s.defaultItems.set(id, Math.max(s.defaultItems.get(id) || 0, 9999));
}

function login(s, now = Math.floor(Date.now() / 1000)) {
  s.profile ??= {};
  // RC7 displays at least initLevel. Repair older level-one grants before
  // evaluating the price, without spending or awarding any resources.
  for (const key of slots) {
    for (const [id,part] of s[key]) {
      part.Level = Math.max(part.Level || 1,partStart(id));
      // Move old public duplicates once. Owner inventory includes synthetic stacks.
      if (s.id !== OWNER_ID && ascended(id) && part.Piece > 0) {
        changePieces(s,id,part,part.Piece);
        part.Piece = 0;
      }
    }
  }
  s.profile.registered ??= now;
  const day = Math.floor(now / 86400);
  if (s.profile.loginDay == null || day > s.profile.loginDay) {
    s.profile.loginStreak = day === s.profile.loginDay + 1 ? (s.profile.loginStreak || 0) + 1 : 1;
    s.profile.loginDays = (s.profile.loginDays || 0) + 1;
    s.profile.loginDay = day;
    s.profile.dailyGames = 0;
  }
  s.profile.lastLogin ??= now;
  refill(s);
  if (s.id !== OWNER_ID || !grantAll) return;
  if (maxEquipment) maximizeEquipment(s);
  for (const { itemType: t, ItemId: id, maxPile } of catalog) {
    if (slots[t]) {
      const map = s[slots[t]];
      const part = map.get(id) || { Level: 1 };
      if (maxEquipment) part.Level = partCap(id) ?? part.Level;
      part.Piece = Math.max(part.Piece || 0, 999);
      map.set(id, part);
    } else if (cosmeticFields.has(t) || ordinary.has(t) || t === 15 || (t === 7 && id !== 1227894837)) {
      // Exploration counters and task points are earned, even in free play.
      if (t === 13 && ((id >= 1196634161 && id <= 1196644440) || id === 1227895603)) continue;
      const quantity = cosmeticFields.has(t) ? 1 : Math.min(maxPile || 99, 999);
      s.defaultItems.set(id, Math.max(s.defaultItems.get(id) || 0, quantity));
      if (t === 10) {
        const key = Math.floor(id / 100);
        const part = s[slots[parts.get(key)?.location]]?.get(key);
        if (part) part.Skin = (part.Skin || 0) | (1 << (id % 100));
      }
    }
  }
}

function inventory(s) {
  const data = { DefaultItems: [] };
  for (const [idx, count] of s.defaultItems) {
    if (idx === AMBER) continue;
    const type = byId.get(idx)?.itemType;
    const field = cosmeticFields.get(type);
    if (field && count > 0) {
      const val = type === 11 ? { KeepOverTime: 0, CanUseTimes: 0, ItemParam: s.emitterStars?.[idx] || 1 } : { TryOverTime: 0 };
      (data[field] ??= []).push({ idx, val });
    } else data.DefaultItems.push({ idx, val: count });
  }
  if (s.kerns?.length) data.KernInfo = { MaxIdx: Math.max(...s.kerns.map(k=>k.idx)), Idx2Kern:s.kerns };
  data.Emitters ??= [{ idx: 1396846640, val: { KeepOverTime: 0, CanUseTimes: 0, ItemParam: 1 } }];
  return data;
}

function levelTasks(s) {
  return (levels.get(s.level)?.LevelTasks || []).map((id) => tasks.get(id)).filter(Boolean);
}

function progress(s, condition, amount = 1, race = 0) {
  s.taskProgress ??= new Map();
  let changed = false;
  for (const task of levelTasks(s)) {
    if (task.condition !== condition) continue;
    if (task.RaceMarks && !(task.RaceMarks & raceMarks[race])) continue;
    if (task.RLChapter && task.RLChapter !== s.rogueMap?.ChapterId) continue;
    if (task.RLLevel && task.RLLevel !== s.rogueMap?.ChapterLevel) continue;
    if ((condition === 0 || condition === 39) && task.tendency !== 4) {
      const lineup = s.lineups.get(s.mainToytop) || s.lineups.get(1);
      if (!lineup?.ToyTops.some((top) => parts.get(top.val.Top)?.tendency === task.tendency)) continue;
    }
    const key = task.TaskID;
    const previous = s.taskProgress.get(key) || 0;
    const next = Math.min(task.maxProcess, previous + amount);
    if (next !== previous) {
      s.taskProgress.set(key, next);
      changed = true;
    }
  }
  return changed;
}

function updateLevel(s, grant) {
  s.taskProgress ??= new Map();
  const current = levelTasks(s);
  for (const task of current) {
    let count;
    if (task.condition === 23) {
      count = 0;
      for (const [i, slot] of slots.entries()) {
        if (task.Location !== 3 && task.Location !== i) continue;
        for (const [id, part] of s[slot]) {
          const row = parts.get(id);
          if (
            part.Level >= task.Param &&
            (!task.Rarity || row?.rarity === task.Rarity) &&
            (task.tendency === 4 || row?.tendency === task.tendency)
          )
            count++;
        }
      }
    } else if (task.condition === 24) {
      count = [...s.defaultItems.keys()].filter((id) => byId.get(id)?.itemType === 11).length;
    } else if (task.condition === 45) count = s.pveProcess;
    if (count != null) s.taskProgress.set(task.TaskID, Math.min(count, task.maxProcess));
  }
  let row = levels.get(s.level);
  const done = current.filter((t) => s.taskProgress.get(t.TaskID) >= t.maxProcess);
  let taskLevel = row?.lvUp_TaskNum && done.length >= row.lvUp_TaskNum;
  while (row && levels.has(s.level + 1) &&
         (taskLevel || (s.id !== OWNER_ID && row.maxExp > 0 && s.exp >= row.maxExp))) {
    s.level++;
    s.exp = Math.max(s.exp, row.maxExp);
    for (const item of row.ObtainLimitedItems || []) grant(item.ID, item.Num);
    // A large XP grant may cross multiple thresholds. Tasks only apply to their own level.
    taskLevel = false;
    row = levels.get(s.level);
  }
}

function taskLists(s) {
  const groups = new Map();
  for (const id of new Set([...levelTasks(s).map((t) => t.TaskID), ...s.claimedTasks.keys()])) {
    const t = tasks.get(id);
    if (!t) continue;
    if (!groups.has(t.taskType)) groups.set(t.taskType, []);
    const claimed = s.claimedTasks.has(id);
    const value = claimed ? t.maxProcess : s.taskProgress?.get(id) || 0;
    groups
      .get(t.taskType)
      .push({
        idx: id,
        val: { TaskProcess: value, TaskStatus: claimed ? 3 : value >= t.maxProcess ? 2 : 1 },
      });
  }
  return [...groups].map(([idx, Tasks]) => ({ idx, val: { Tasks } }));
}
module.exports = { AMBER, grantPart, pieces, changePieces, OWNER_ID, starter, login, inventory, refill, progress, updateLevel, taskLists, partStart, partCap, partCost, raceGold, raceRewards };
