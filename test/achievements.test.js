const test = require("node:test");
const assert = require("node:assert/strict");
const {createDefaultPlayerState,serializePlayerState,deserializePlayerState}=require("../server/server");
const {claim,snapshot,bossWin,add}=require("../server/achievements");
const rules=require("../server/data/Achievements.json");
const rule=(condition,sub="")=>rules.find(r=>r.condition===condition && r.sub===sub && r.tiers.length);
const detail=(s,r)=>snapshot(s).Detail.find(d=>d.idx===r.id)?.val;
const reload=s=>deserializePlayerState(serializePlayerState(s));

test("achievement tiers pay once across restarts and finish with a timestamp",()=>{
  let s=createDefaultPlayerState(10002);
  const level=rule(6);
  assert.equal(claim(s,level.id),null);
  assert.equal(claim(s,rule(10).id),null);
  s.level=10;
  assert.deepEqual(claim(s,level.id),level.tiers.slice(0,2).flatMap(t=>t.Rewards));
  s=reload(s);
  assert.deepEqual(detail(s,level),{Value:10,Level:3,RewardTime:0});
  assert.deepEqual(claim(s,level.id),[]);
  s.level=40;
  assert.deepEqual(claim(s,level.id),level.tiers.slice(2).flatMap(t=>t.Rewards));
  s=reload(s);
  assert.ok(detail(s,level).RewardTime>0);
  assert.equal(detail(s,level).Level,5);
  assert.deepEqual(claim(s,level.id),[]);
});

test("boss progress respects saved difficulty and counts repeat clears separately",()=>{
  const s=createDefaultPlayerState(10002);
  s.rogueLevelProcess.set(1,3);
  assert.equal(detail(s,rule(18,"30001")).Value,1);
  assert.equal(detail(s,rule(18,"30002")),undefined);
  assert.equal(detail(s,rule(18,"40001")),undefined);
  bossWin(s,3,1);
  assert.equal(detail(reload(s),rule(18,"30001")).Value,2);
});

test("virtual balances never qualify and earned counters survive reload",()=>{
  const s=createDefaultPlayerState(10002);
  s.profile.resourceFlags=7;
  assert.equal(claim(s,rule(10).id),null);
  assert.equal(claim(s,rule(9).id),null);
  add(s,"spent",10000);
  assert.equal(detail(reload(s),rule(9)).Value,10000);
  assert.equal(claim(createDefaultPlayerState(10003),rule(9).id),null);
});

test("client notification lookup never attempts a missing Level0 for statistics",()=>{
  const s=createDefaultPlayerState(10002);
  for(const {idx,val} of snapshot(s).Detail) {
    const tiers=rules.find(r=>r.id===idx).tiers;
    if (!val.RewardTime && val.Level<=tiers.length) assert.ok(tiers[val.Level-1]);
  }
});
