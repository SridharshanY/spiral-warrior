const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createDefaultPlayerState,serializePlayerState,deserializePlayerState} = require("../server/server");
const progression = require("../server/progression");

test("14 owned parts and two Championship matches reach Ninja Kingdom after restart", () => {
  let s = createDefaultPlayerState(10002);
  s.level = 5;
  s.exp = 195;
  for (const id of [2008,2011,2014,2017,2020]) s.midParts.set(id,{Level:1,Piece:0});
  const awards = [];
  const check = () => progression.updateLevel(s,(id,num)=>awards.push([id,num]));
  progression.progress(s,0,1,5);
  check();
  assert.equal(s.level,5);
  assert.equal(s.taskProgress.get(1278227505),14);
  s = deserializePlayerState(serializePlayerState(s));
  progression.progress(s,0,1,5);
  check();
  const chapter = require("../server/data/RogueLikeChapter.json").Items.find(
    t=>t.ChapterId===3 && t.ChapterLevel===1);
  assert.equal(s.level,chapter.PlayerLevel);
  assert.equal(require("../server/data/LevelOpen.json").Items.find(t=>t.Id===s.level).levelGPA,25);
  s = deserializePlayerState(serializePlayerState(s));
  check();
  assert.deepEqual(awards,[[1227894833,20000]]);
});
