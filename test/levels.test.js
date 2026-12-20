const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createDefaultPlayerState,serializePlayerState,deserializePlayerState} = require("../server/server");
const progression = require("../server/progression");
const levels = require("../server/data/LevelOpen.json").Items;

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
