const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createDefaultPlayerState,serializePlayerState,deserializePlayerState} = require("../server/server");
const progression = require("../server/progression");
const levels = require("../server/data/LevelOpen.json").Items;

test("competition gold is independent of wallet balance and resets at UTC midnight", () => {
  const state = createDefaultPlayerState(10002);
  state.level = 2;
  state.gold = 20000;
  const gold = {ID:1227894833,Num:500};
  const xp = {ID:1227894837,Num:15};
  for (const row of levels) assert.ok(progression.raceGold({...state,level:row.Id}).limit > 0);
  assert.deepEqual(progression.raceGold(state,0),{day:0,limit:20000,earned:0});
  progression.raceRewards(state,[{...gold,Num:19900}],0);
  const restored = deserializePlayerState(serializePlayerState(state));
  assert.deepEqual(progression.raceRewards(restored,[gold,xp],1),[{...gold,Num:100},xp]);
  assert.deepEqual(progression.raceRewards(restored,[gold,xp],86399999),[xp]);
  assert.deepEqual(progression.raceRewards(restored,[gold,xp],86400000),[gold,xp]);
});

test("public level thresholds 1–40 grant each reward once across saves", () => {
  let state = createDefaultPlayerState(10002);
  const awards = [];
  const check = () => progression.updateLevel(state,(ID,Num)=>awards.push({ID,Num}));
  for (const row of levels) {
    assert.equal(state.level,row.Id);
    state.exp = row.maxExp-1;
    check();
    assert.equal(state.level,row.Id);
    state.exp++;
    check();
    state = deserializePlayerState(serializePlayerState(state));
    progression.login(state);
    check();
    assert.equal(state.level,Math.min(40,row.Id+1));
    assert.equal(state.topParts.size,3);
  }
  assert.deepEqual(awards,levels.slice(0,-1).flatMap(row=>row.ObtainLimitedItems || []));
});

test("a single XP award can advance multiple levels without repeating rewards", () => {
  const state = createDefaultPlayerState(10003);
  state.exp = 85;
  const awards = [];
  progression.updateLevel(state,(ID,Num)=>awards.push({ID,Num}));
  assert.equal(state.level,4);
  assert.deepEqual(awards,levels.slice(0,3).flatMap(row=>row.ObtainLimitedItems || []));
  progression.updateLevel(state,()=>assert.fail("repeat award"));
});

test("public starter keeps three complete level-one tops and an empty wallet after reload", () => {
  const fresh = createDefaultPlayerState(10002);
  const restored = deserializePlayerState(JSON.parse(JSON.stringify(serializePlayerState(fresh))));
  for (const s of [fresh, restored]) {
    assert.deepEqual([s.level,s.exp,s.gold,s.diamond,s.guideStep],[1,0,0,0,0]);
    for (const balance of s.currency.values()) assert.equal(balance,0);
    const team = s.lineups.get(1).ToyTops;
    assert.equal(team.length,3);
    for (const [key,parts] of [["Top",s.topParts],["Mid",s.midParts],["Bot",s.botParts]]) {
      assert.equal(parts.size,3);
      assert.deepEqual(new Set(team.map(t=>t.val[key])),new Set(parts.keys()));
      for (const part of parts.values()) assert.deepEqual([part.Level,part.Piece],[1,0]);
    }
  }
});

test("Thunderclap repair matches the displayed 74/2 pieces and 100 gold",()=>{
  const s=createDefaultPlayerState(10002);
  s.midParts.set(2035,{Level:1,Piece:74});
  s.gold=20634;
  progression.login(s);
  const part=s.midParts.get(2035);
  assert.deepEqual(part,{Level:3,Piece:74});
  assert.equal(s.gold,20634);
  const cost=progression.partCost(2035,part.Level);
  assert.equal(cost.piece,2);
  assert.equal(cost.item.find(r=>r.id===1227894833).num,100);
  part.Level=4;
  progression.login(s);
  assert.equal(part.Level,4);
});

test("each upgradeable part begins on a priced level",()=>{
  for(const r of require("../server/data/Item.json").Items){
    if(r.Delete || ![0,1,2].includes(r.itemType) || !progression.partCap(r.ItemId)) continue;
    const start=progression.partStart(r.ItemId);
    if(start<progression.partCap(r.ItemId))
      assert.ok(progression.partCost(r.ItemId,start).item.some(i=>i.id===1227894833),r.ItemId);
  }
});
