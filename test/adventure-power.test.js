const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const chapters = require("../server/data/RogueLikeChapter.json").Items;
const rows = chapters.filter(r=>r.ChapterId>=1 && r.ChapterId<=10);
const manager = {getItem:(id,difficulty)=>rows.find(r=>r.ChapterId===id && r.ChapterLevel===difficulty)};
class Top {
  constructor(){this.parts=[];}
  setLevelPart(...args){this.parts.push(args);}
}
const ctx = {p:{default:Top},c:{default:{instance:{rogueLikeChapterManager:manager}}},
  u:{SyncDataManager:{getID:()=>10002}}};
vm.runInNewContext(fs.readFileSync(require.resolve("../tools/adventure_power.js"),"utf8"),ctx);
test("Adventure scaling follows all 30 campaign rows and excludes training and special maps",()=>{
  assert.equal(rows.length,30);
  for(const r of rows){
    const level=ctx.adventureFloor({chapterId:r.ChapterId,chapterLevel:r.ChapterLevel});
    assert.equal(level,r.FinalBossToyTop+1);
  }
  for(const id of [-1,0,1001]) assert.equal(ctx.adventureFloor({chapterId:id,chapterLevel:1}),1);
});
test("Forestia's entry lineup preserves upgrades, skins and kerns without mutating owned parts",()=>{
  const part=(id,level)=>({data:{id,level,skinIdx:2,kernArray:[5]}});
  const team={toyTopInfoArray:[{top:part(2001,6),middle:part(2002,1),bottom:part(2003,2)}]};
  const before=JSON.stringify(team);
  const copy=ctx.adventureStartingTeam({chapterId:1,chapterLevel:1},team);
  assert.deepEqual(copy.toyTopInfoArray[0].parts,[[2001,6,2,[5],10002],[2002,5,2,[5],10002],[2003,5,2,[5],10002]]);
  assert.equal(ctx.adventureStartingTeam({chapterId:-1,chapterLevel:1},team),team);
  assert.equal(JSON.stringify(team),before);
});
