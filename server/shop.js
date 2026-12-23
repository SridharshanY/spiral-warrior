"use strict";

const {Logic} = require("./proto");
const ret = Logic.E_ShopOprRet;
const TIME_SLIDER = 0x47303030; // G000 in the client item table
const DAY = 86400;

// Match the server login calendar. Weeks begin on Monday UTC.
function periods(seconds) {
  const day = Math.floor(seconds / DAY);
  const date = new Date(seconds * 1000);
  const year = date.getUTCFullYear();
  return [null,day,Math.floor((day+3)/7),year*12+date.getUTCMonth(),year];
}

function rollover(s, now) {
  s.profile ??= {};
  const last = s.profile.shopDay ?? s.profile.loginDay;
  const today = periods(now);
  if (last != null && last >= today[1]) return false;
  if (last != null) {
    const prior = periods(last*DAY);
    for (let i=1;i<=4;i++) {
      if (today[i] !== prior[i]) s.limitEvents.delete(i);
    }
    s.shopPageRefreshTimes.clear();
  }
  s.profile.shopDay = today[1];
  return last != null;
}

function purchase(s, item, type, num, freeMoney) {
  if (!item || !item.goodsStatus || (item.shopType === 0 &&
      !s.dailyShop?.items.some(entry=>entry.val.GoodsID === item.Id))) {
    return ret.E_SHOPRET_INVALID_GOOGS;
  }
  if (s.level < item.limitLevel) return ret.E_SHOPRET_LEVEL_LIMITE;
  const bought = s.limitEvents.get(item.LimitType)?.get(item.Id) || 0;
  if (!Number.isInteger(num) || num < 1 || num > 1000 ||
      (item.limitTimes && bought + num > item.limitTimes)) return ret.E_SHOPRET_TIMES_LIMITE;

  const price = item.diamond || item.gold || item.TimeSlider || item.Worth?.Num || 0;
  const expected = item.diamond ? 0 : item.gold ? 1 : item.TimeSlider ? 2 : 3;
  // Zero-price gifts are sent as either gold or gems by different shop views.
  if (price ? type !== expected : type !== 0 && type !== 1) return ret.E_SHOPRET_INVALID_MONEY;
  let cost = 0;
  for (let i=0;i<num;i++) {
    const discount = Math.min(100,item.Discount?.[bought+i] || 0);
    cost += Math.ceil((1-discount/100)*price);
  }
  if (type < 2) {
    const key = type === 0 ? "diamond" : "gold";
    if (!freeMoney && s[key] < cost) return ret.E_SHOPRET_MONEY_LIMITE;
    if (!freeMoney) s[key] -= cost;
  } else {
    const id = type === 2 ? TIME_SLIDER : item.Worth.ID;
    const wallet = s.defaultItems.has(id) ? s.defaultItems : s.currency;
    const balance = wallet.get(id) || 0;
    if (balance < cost) return ret.E_SHOPRET_MONEY_LIMITE;
    if (cost) wallet.set(id,balance-cost);
  }
  if (!s.limitEvents.has(item.LimitType)) s.limitEvents.set(item.LimitType,new Map());
  s.limitEvents.get(item.LimitType).set(item.Id,bought+num);
  return {cost};
}

function toShopItemProto(s) {
  return {
    GoodsID: s.Id,
    DescriptionID: s.descriptionID || 1,
    RewardList: (s.ItemList || []).map((it) => ({ idx: it.ID, val: it.Num })),
    LimitTimes: s.limitTimes || 0,
    Diamond: s.diamond || 0,
    Gold: s.gold || 0,
    LimitLevel: s.limitLevel || 1,
    TimeSlider: s.TimeSlider || 0,
    DisCount: (s.Discount || []).map((d, i) => ({ idx: i, val: d })),
    LimitType: s.LimitType || 0,
    Page: s.pageIdx || 0,
    CurrencyId: s.Worth ? s.Worth.ID : 0,
    CurrencyNum: s.Worth ? s.Worth.Num : 0,
  };
}

// The normal tab combines the standard part slots and the DailyPlus shelf.
const REFRESH_COST = 200;
const limits = new Map(require("./data/LevelOpen.json").Items.map(r=>[r.Id,r.maxDailyShopNum]));
const slots = new Map();
for (const row of require("./data/ShopItem.json").Items) {
  if (row.shopType !== 0 || !row.goodsStatus || row.Probability <= 0) continue;
  if (!slots.has(row.idxInPage)) slots.set(row.idxInPage,[]);
  slots.get(row.idxInPage).push(row);
}

function pick(rows) {
  let roll = Math.random()*rows.reduce((sum,row)=>sum+row.Probability,0);
  for (const row of rows) {
    roll -= row.Probability;
    if (roll < 0) return row;
  }
  return rows.at(-1);
}

function inventory(s, existing=[], refreshPage=null) {
  const previous = new Map(existing.map(entry=>[entry.idx,entry]));
  const items=[];
  const bought=s.limitEvents.get(1);
  for (const [idx,rows] of slots) {
    const page=rows[0].pageIdx;
    if (page===1 && idx>(limits.get(s.level) ?? 3)) continue;
    const old=previous.get(idx);
    if (old && refreshPage!==(page===999 ? 1 : page)) {
      items.push(old);
      continue;
    }
    const eligible=rows.filter(row=>row.limitLevel<=s.level);
    if (!eligible.length) continue;
    const alternatives=eligible.filter(row=>row.Id!==old?.val.GoodsID &&
      !(bought?.get(row.Id)>=row.limitTimes));
    if (old && !alternatives.length) {
      items.push(old);
      continue;
    }
    const row=pick(alternatives.length ? alternatives : eligible);
    items.push({idx,val:toShopItemProto(row)});
  }
  return items;
}

function generate(s,now=Math.floor(Date.now()/1000)) {
  return s.dailyShop={
    slotted:true,
    nextUpdateTime:(Math.floor(now/DAY)+1)*DAY-1514764800,
    items:inventory(s)
  };
}

function unlock(s) {
  if (s.dailyShop.slotted) s.dailyShop.items=inventory(s,s.dailyShop.items);
}

function refresh(s,page,freeMoney) {
  if (![1,2,3,4,5,6].includes(page) || (!freeMoney && s.diamond<REFRESH_COST)) return false;
  const previous=s.dailyShop.items;
  const next=inventory(s,previous,page);
  if (!next.some((entry,i)=>entry!==previous[i])) return false;
  if (!freeMoney) s.diamond-=REFRESH_COST;
  s.dailyShop.items=next;
  s.shopPageRefreshTimes.set(page,(s.shopPageRefreshTimes.get(page)||0)+1);
  return true;
}

// RC7 merges nested RewardList and DisCount maps by key. An index with no
// value clears the entire old offer before the next entry recreates it.
function stockPacket(items) {
  return [...Array.from(slots.keys(),idx=>({idx})),...items];
}

module.exports = {rollover,purchase,toShopItemProto,generate,unlock,refresh,stockPacket};
