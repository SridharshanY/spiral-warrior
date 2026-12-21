const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = fs.readFileSync(require.resolve("../tools/adventure_layout.js"),"utf8");

class GridMap extends Map {
  add(id,grid) { this.set(id,grid); }
  at(id) { return this.get(id); }
  values() { return Array.from(super.values()); }
}
function fixture() {
  const storage = new Map();
  const b = {
    createId: (x,y)=>10000*y+x,
    create(x,y,pathType) {
      return {x,y,id:this.createId(x,y),pathType,nextList:[],fromList:[]};
    },
    createMap() {
      const map = new GridMap();
      let prev;
      for (const g of [this.create(3,0,4),this.create(3,1,0),this.create(3,2,5)]) {
        map.add(g.id,g);
        if (prev) { prev.nextList.push(g); g.fromList.push(prev); }
        prev = g;
      }
      return map;
    }
  };
  const ctx = {b,i:{Start:4,Boss:5,Brench:2},es:{DictionaryNum:GridMap},
    cc:{sys:{localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}}},
    u:{SyncDataManager:{getID:()=>10002}}};
  vm.runInNewContext(source,ctx);
  const mgr = {chapterId:1,chapterLevel:1};
  const saved = {RandomSeed:321,Nodes:{10003:{Status:3},10002:{Status:2}}};
  return {ctx,mgr,saved,storage};
}

test("Chapter 1 restores a missing saved branch and keeps it after another launch",()=>{
  const {ctx,mgr,saved} = fixture();
  const before = JSON.stringify(saved);
  for (const manager of [mgr,{chapterId:1,chapterLevel:1}]) {
    const map = ctx.resumeAdventure(manager,saved);
    assert.equal(map.at(10002).fromList[0],map.at(10003));
    assert.ok(map.at(10003).nextList.includes(map.at(10002)));
    assert.equal(JSON.stringify(saved),before);
  }
});

test("Chapter 1 rebuilds a disconnected cached route instead of stranding the player",()=>{
  const {ctx,mgr,saved,storage} = fixture();
  ctx.rememberAdventure(mgr,321,ctx.b.createMap());
  const key = ctx.adventureLayoutKey(mgr);
  const broken = JSON.parse(storage.get(key));
  broken.rows[1][6] = [];
  storage.set(key,JSON.stringify(broken));
  delete mgr._adventureLayout;
  const map = ctx.resumeAdventure(mgr,saved);
  assert.ok(map.at(10003).nextList.includes(map.at(20003)));
  assert.ok(map.at(10002));
});

test("Chapter 1 loads an intact route without generating a replacement",()=>{
  const {ctx,mgr,saved} = fixture();
  const original = ctx.resumeAdventure(mgr,saved);
  ctx.b.createMap = ()=>assert.fail("unexpected regeneration");
  const restored = ctx.resumeAdventure({chapterId:1,chapterLevel:1},saved);
  const links = map => map.values().map(g=>[g.id,g.nextList.map(child=>child.id)]);
  assert.deepEqual(links(restored),links(original));
});
