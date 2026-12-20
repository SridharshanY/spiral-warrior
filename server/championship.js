"use strict";

const ranks = new Map(require("./data/LeagueRank.json").Items.map(row=>[row.Level,row]));
const epoch = 1514736000; // 2018-01-01 at UTC+8, the client's countdown origin
const seconds = () => Math.floor(Date.now()/1000)-epoch;
const day = () => Math.floor(seconds()/86400);
const bit = slot => 1 << (slot % 15);

function wins(mask) {
  let count = 0;
  for (let i=0;i<15;i++) if (mask & bit(i)) count++;
  return count;
}

function prepare(state, today=day()) {
  const h = state.raceHistory.get(5);
  const p = state.profile;
  if (p.championDay != null) return;
  // Earlier servers stored a count. Recover the slots of the client-generated bots.
  let mask = 0;
  for (const id of p.championWins || []) {
    if (Number(id)<0) mask |= bit(-Number(id));
  }
  if (p.championResult?.won) mask |= bit(p.championResult.slot);
  for (let slot=1;slot<=15 && wins(mask)<Math.min(h.Win,15);slot++) mask |= bit(slot);
  h.Win = mask;
  p.championDay = today;
}

function standings(state, level, mask) {
  const n = wins(mask);
  const rows = [{id:String(state.id),winNum:n,joinIdx:0}];
  // The first two divisions use the client's RobotRankData scoring.
  const target = ranks.get(level).directLevelupWinNum;
  const start = level <= 2 ? target-1 : Math.min(14,target-1);
  const offset = (level+state.id)%10 * 15;
  for (let slot=1;slot<=14;slot++) {
    rows.push({id:String(-offset-slot),joinIdx:slot,winNum:Math.max(0,start-slot+1)});
  }
  return rows.sort((a,b)=>b.winNum-a.winNum);
}

function qualify(state, today=day()) {
  const h = state.raceHistory.get(5);
  const p = state.profile;
  const rank = ranks.get(h.RaceScore);
  const count = wins(h.Win);
  const direct = count >= rank.directLevelupWinNum;
  if (!direct && today <= p.championDay) return null;
  const place = 1+standings(state,h.RaceScore,h.Win).filter(row=>row.winNum>count).length;
  const eligible = count >= rank.MinCalcWinNum;
  const advance = eligible && (direct || place<=rank.LevelupIndex) && ranks.has(h.RaceScore+1);
  const down = eligible && place>rank.KeepIndex && h.RaceScore>1;
  const delta = advance ? 1 : down ? -1 : 0;
  const reward = advance ? rank.LevelupReward : place<=rank.KeepIndex ? rank.KeepReward : rank.LowReward;
  p.previousChampionship = {index:h.LeagueIndex,level:h.RaceScore,mask:h.Win,place};
  h.RaceScore += delta;
  h.MaxScore = Math.max(h.MaxScore || 1,h.RaceScore);
  h.LeagueIndex++;
  h.Win = 0;
  h.Lose = 0;
  h.LoseTimes = [];
  h.Vouchers = Math.max(10,h.Vouchers);
  p.championDay = today;
  p.championWins = [];
  delete p.championPending;
  return {delta,place,direct,box:eligible ? reward[0].ID : null};
}

function chestAction(boxes, box, action, now=seconds()) {
  const end = box.val.CanOpenTime;
  if (action === "start") {
    if (end) return {status:"unchanged"};
    if (boxes.some(other=>other.val.CanOpenTime>now)) return {status:"busy"};
    return {status:"start"};
  }
  const remaining = end ? Math.max(0,end-now) : Infinity;
  if (remaining === 0) return {status:"open",cost:0};
  if (action === "claim") return {status:"waiting"};
  return {status:"speed",remaining};
}

module.exports = {ranks,seconds,day,bit,wins,prepare,standings,qualify,chestAction};
