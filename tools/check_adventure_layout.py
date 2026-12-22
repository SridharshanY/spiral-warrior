"""Run the patched Adventure loader against a missing Forestia branch."""
from pathlib import Path
import subprocess
from mobile_v2 import patch_adventure

source = patch_adventure(Path("scratch/js_96/project.js").read_text(encoding="utf8"))
start = source.index("function adventureLayoutKey(")
loader = source[start:source.index("e.prototype.enterMap = function", start)]
test = """
const assert=require("node:assert/strict");
class Dict extends Map {
  add(k,v){this.set(k,v)}
  at(k){return this.get(k)}
  values(){return Array.from(super.values())}
}
const es={DictionaryNum:Dict},i={Start:4,Boss:5,Brench:2};
const storage=new Map(),cc={sys:{localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}}};
const saved={ChapterId:1,ChapterLevel:1,RandomSeed:116755029,Version:282966356,
  Nodes:{3:{Event:{EventId:0}},20001:{Status:3,Event:{EventId:100141,LocationExports:[200033,200023]}}}};
const u={SyncDataManager:{getID:()=>10001,getRogueLikeInfo:()=>({RogueLikeMap:saved}),hasRoguelikeChapterOver:()=>false}};
const c={default:{instance:{rogueLikeManager:{getItem:()=>null}}}},r={RogueLikeEvent:{create:()=>({})}};
const b={createId:(x,y)=>x+10000*y,create:(x,y,pathType)=>({x,y,id:x+y*10000,pathType,nextList:[],fromList:[]}),
 createMap(){
   const m=new Dict(),start=b.create(3,0,4),mid=b.create(2,2,0),boss=b.create(3,8,5);
   for(const g of [start,mid,boss])m.add(g.id,g);
   start.nextList.push(mid);mid.fromList.push(start);
   mid.nextList.push(boss);boss.fromList.push(mid);
   return m;
 }};
function e(){this.status={Location:20001,ToyTops:[{HP:20930}]};this.setStartGrid=()=>{}}
Object.defineProperty(e.prototype,"map",{get(){return this._map}});
""" + loader + """
for(const phase of ["missing","restart","corrupt"]) {
 if(phase==="corrupt")storage.set([...storage.keys()][0],"invalid");
 const mgr=new e();
 if(phase==="restart") b.createMap=()=>{throw Error("layout not restored")};
 else if(phase==="missing") globalThis.savedCreate=b.createMap;
 else b.createMap=globalThis.savedCreate;
 assert(mgr.loadMap());assert.equal(mgr.currentGrid.id,20001);
 assert.equal(mgr.currentGrid.event.EventId,100141);
 assert.equal(mgr.currentGrid.fromList[0].id,20002);
 assert.equal(mgr.map.at(3).nextList[0].nextList[0].id,80003);
 assert.equal(saved.Nodes[20001].Status,3);assert.deepEqual(mgr._hpArray,[20930]);
}
console.log("Forestia branch recovery passed");
"""
subprocess.run(["node"],input=test.encode(),check=True)

start = source.index("e.prototype.dealHp = function(e, t, n) {")
repair = source[start:source.index("e.prototype.isCompleteAll", start)]
test = 'const assert=require("node:assert/strict"); function e(){}\n' + repair + """
const team = new e();
team.getToyTopMaxHp = () => [6633,8724,9773];
team._hpArray = [0,5352,0];
team.dealHp(.4, undefined, true);
assert.deepEqual(team._hpArray,[1327,8724,1955]);
team._hpArray = [0,100,0];
team.dealHp(.4, undefined, true);
assert.deepEqual(team._hpArray,[1327,3590,1955]);
console.log("Adventure repair passed");
"""
subprocess.run(["node"],input=test.encode(),check=True)
