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

module.exports = {rollover,purchase};
