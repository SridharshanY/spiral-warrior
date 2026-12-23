"use strict";

const rules = require("./data/Achievements.json");
const parts = new Map(require("./data/TopPartData.json").Items.map(p=>[p.Id,p.tendency]));
const items = new Map(require("./data/Item.json").Items.map(i=>[i.ItemId,i.itemType]));
const categories = ["Attack","Defense","Persistence","Balance"];
const SCORE = 1227894839;

function add(s,key,n=1) {
  if (!(n>0)) return;
  const stats = s.profile.achievementStats ??= {};
  stats[key] = (stats[key] || 0)+n;
}

function bossWin(s,chapter,difficulty) {
  const key = chapter*10000+difficulty;
  const prior = (s.rogueLevelProcess.get(difficulty)||0)>=chapter ? 1 : 0;
  const stats = s.profile.achievementStats ??= {};
  stats[key] = Math.max(stats[key]||0,prior)+1;
}

function values(s) {
  const p=s.profile || {}, stats=p.achievementStats || {};
  const max={All:0}, upgrades={All:0};
  const kinds={LocationTop:s.topParts.size,LocationMiddle:s.midParts.size,
    LocationBottom:s.botParts.size,Emitter:0,Scene:0,PartSkin:0};
  kinds.AllPartType=kinds.LocationTop+kinds.LocationMiddle+kinds.LocationBottom;
  for (const slot of [s.topParts,s.midParts,s.botParts]) {
    for (const [id,part] of slot) {
      const kind=categories[parts.get(id)];
      for (const k of [kind,"All"]) {
        max[k]=Math.max(max[k]||0,part.Level);
        upgrades[k]=(upgrades[k]||0)+Math.max(0,part.Level-1);
      }
      for(let bits=(part.Skin||0)&~1;bits;bits &= bits-1) kinds.PartSkin++;
    }
  }
  for (const [id,count] of s.defaultItems) {
    if (count>0 && items.get(id)===11) kinds.Emitter++;
    if (count>0 && items.get(id)===27) kinds.Scene++;
  }
  const champion=s.raceHistory.get(5);
  return ({condition,sub})=>{
    switch(condition) {
      case 1: return sub==="All" ? (stats.CHAMPION_RACE||0)+(stats.MPO_RACE||0) : stats[sub];
      case 2: return champion?.RaceScore;
      case 4: return upgrades[sub];
      case 5: return max[sub];
      case 6: return s.level;
      case 9: return stats.spent;
      case 10: return s.earnedItems?.get(1227894833);
      case 11: return s.pveProcess;
      case 12: return stats.chests;
      case 14: return kinds[sub];
      case 16: return Math.max(stats.wins||0,p.championWins?.length||0);
      case 18: return stats[sub] || ((s.rogueLevelProcess.get(Number(sub)%10000)||0)>=Math.floor(Number(sub)/10000) ? 1 : 0);
      case 19: return s.earnedItems?.get(Buffer.from(sub).readUInt32BE());
      case 24: return p.loginDays;
      case 26: return stats.gymGold;
      case 27: return Math.max(0,...Array.from(s.buildings.values(),b=>b.Level));
    }
  };
}

function snapshot(s) {
  const value=values(s);
  const Detail=[];
  for(const rule of rules) {
    const saved=s.profile?.achievementClaims?.[rule.id];
    const Value=Math.min(2147483647,Math.max(value(rule)||0,saved?.value||0));
    if (!Value) continue;
    // Statistics have MaxLevel 0. Level 1 skips the client's Level0 reward lookup.
    const Level=Math.min(rule.tiers.length || 1,(saved?.count||0)+1);
    Detail.push({idx:rule.id,val:{Level,Value,RewardTime:saved?.time||0}});
  }
  return {Detail,TotalScore:s.earnedItems?.get(SCORE)||0};
}

// The request contains only an ID. Settle every already-earned tier atomically.
function claim(s,id) {
  const rule=rules.find(r=>r.id===id);
  if (!rule?.tiers.length) return null;
  const saved=s.profile.achievementClaims?.[id];
  const value=values(s)(rule)||0;
  let count=saved?.count||0;
  const rewards=[];
  while (count<rule.tiers.length && value>=rule.tiers[count].ConditionParam) {
    rewards.push(...rule.tiers[count++].Rewards);
  }
  if (!rewards.length) return saved ? [] : null;
  const time=count===rule.tiers.length ? Math.floor(Date.now()/1000)-1514736000 : 0;
  (s.profile.achievementClaims ??= {})[id]={count,value,time};
  return rewards;
}

module.exports={snapshot,claim,add,bossWin};
