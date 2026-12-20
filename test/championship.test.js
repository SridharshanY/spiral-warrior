const {test} = require("node:test");
const assert = require("node:assert/strict");
const league = require("../server/championship");
const {createDefaultPlayerState} = require("../server/server");

test("migrate existing wins to opponent flags and settle only once",()=>{
  const s = createDefaultPlayerState(10002);
  const h = s.raceHistory.get(5);
  h.Win = 2;
  s.profile.championWins = ["-46","-49"];
  league.prepare(s,40);
  assert.equal(h.Win,18);
  assert.equal(league.wins(h.Win),2);
  assert.equal(league.qualify(s,40),null);
  const settled = league.qualify(s,41);
  assert.equal(settled.place,3);
  assert.equal(settled.delta,1);
  assert.equal(h.RaceScore,2);
  assert.equal(league.qualify(s,41),null);
});

test("rank limits, minimum wins, ties and 15 unique roster slots",()=>{
  const s = createDefaultPlayerState(10002);
  const h = s.raceHistory.get(5);
  league.prepare(s,1);
  assert.equal(league.qualify(s,2).box,null);
  for (let level=1;level<=31;level++) {
    h.RaceScore=level;
    const count=Math.min(14,league.ranks.get(level).directLevelupWinNum);
    h.Win=(1<<(count+1))-2;
    const rows=league.standings(s,level,h.Win);
    assert.equal(new Set(rows.map(x=>x.id)).size,15);
    assert.equal(new Set(rows.map(x=>x.joinIdx)).size,15);
    assert.equal(rows.find(r=>r.id==="10002").winNum,count);
    const result=league.qualify(s,level+2);
    assert.equal(result.delta,level===31?0:1);
    assert.equal(h.RaceScore,Math.min(31,level+1));
  }
  h.Win=6;
  assert.equal(league.qualify(s,34).delta,-1);
});

test("chest timer survives serialization and unlocks at the exact deadline",()=>{
  const a={val:{CanOpenTime:3600}},b={val:{CanOpenTime:0}};
  const boxes=[a,b];
  assert.equal(league.chestAction(boxes,b,"start",3599).status,"busy");
  assert.equal(league.chestAction(boxes,a,"claim",3599).status,"waiting");
  assert.equal(league.chestAction(boxes,JSON.parse(JSON.stringify(a)),"claim",3600).status,"open");
  assert.equal(league.chestAction(boxes,b,"start",3600).status,"start");
});
