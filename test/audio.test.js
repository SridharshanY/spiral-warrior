const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const test = require("node:test");

test("effect bursts leave room for voice, music and looping effects", () => {
  let clock = 1000, next = 1, limit = 8;
  const active = new Map([[0,"music"],[1,"voice"]]);
  const audioEngine = {
    getMaxAudioInstance:()=>limit,
    setMaxAudioInstance:n=>{limit=n;},
    getState:id=>active.has(id)?1:-1,
    play(clip) {
      if (active.size>=limit) return -1;
      active.set(++next,clip.name);
      return next;
    },
    stop(id){active.delete(id);}
  };
  const cc={audioEngine,loader:{load(asset,cb){cb(null,{name:asset.uuid});}}};
  const ctx={cc,console:{log(){},warn:assert.fail},o:{default:{}},t:{},Date:{now:()=>clock}};
  vm.runInNewContext(fs.readFileSync("tools/audio_effects.js","utf8"),ctx);
  const loop=ctx.t.playEffect({name:"spin"},true);
  for(let n=0;n<100;n++){
    clock+=55;
    assert.ok(ctx.t.playEffect({name:"impact"},false,"impact")>=0);
    assert.equal(ctx.t.playEffect({name:"impact"},false,"impact"),-1);
  }
  assert.equal(active.size,15);
  limit=14;
  assert.ok(ctx.t.playEffect({name:"release"},false)>=0);
  for (const id of [0,1,loop]) assert.ok(active.has(id));
  limit=32;
  cc.swBattleCue("selection");
  clock+=100;
  cc.swBattleCue("click");
  assert.ok([...active.values()].some(x=>x.startsWith("232d4573")));
  assert.ok([...active.values()].some(x=>x.startsWith("eaf2192b")));
  ctx.o.default.isClosePlayEffect=true;
  const before=next;
  cc.swBattleCue("selection");
  ctx.t.playEffect({name:"muted"},false);
  assert.equal(before,next);
});
