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
