const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const {spawn} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {Logic,PlayerDbDataProto} = require("../server/proto");
const url = process.env.TEST_POSTGRES_URL;

test("PostgreSQL migration, concurrent saves and Adventure restart", {skip:!url,timeout:30000},async t=>{
  const {Client} = require("pg");
  const {importSaves} = require("../server/import-saves");
  const {openStore} = require("../server/postgres");
  const target = new URL(url);
  assert.equal(target.hostname,"127.0.0.1");
  const admin = new Client({connectionString:url});
  await admin.connect();
  const name = "sw_test_"+process.pid+"_"+Date.now();
  await admin.query("CREATE DATABASE "+name);
  target.pathname = "/"+name;
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"sw-db-"));
  const store = openStore(target.href);
  let child,ws;
  async function stop(){
    ws?.close();
    if (child && child.exitCode===null && !child.signalCode) {
      const exited=once(child,"exit");
      child.kill();
      await exited;
    }
  }
  t.after(async()=>{
    await stop();
    await store.close();
    await admin.query("DROP DATABASE "+name);
    await admin.end();
    fs.rmSync(dir,{recursive:true});
  });
  const state = require("../server/save_10001.json");
  const save = path.join(dir,"player_10001.json");
  fs.writeFileSync(save,JSON.stringify({...state,topParts:null}));
  await assert.rejects(importSaves(store,dir),{code:"23514"});
  fs.writeFileSync(save,JSON.stringify({...state,rogueMap:{Version:0},rogueLevelProcess:[[1,1]]}));
  assert.equal(await importSaves(store,dir),1);
  await assert.rejects(importSaves(store,dir),{code:"42P06"});
  const first = await store.load(10001);
  const writes = await Promise.allSettled([1,2].map(()=>store.checkpoint(first.state,first.revision)));
  assert.equal(writes.filter(r=>r.status==="fulfilled").length,1);
  assert.ok(["23505","STALE_SAVE"].includes(writes.find(r=>r.status==="rejected").reason.code));
  async function connect(){
    child=spawn(process.execPath,[require.resolve("../server/server")],{
      env:{...process.env,PORT:"20019",DATABASE_URL:target.href,REQUIRE_DATABASE:"1",SAVE_FILE:"",RESET_SAVE:"0",UNLIMITED_CURRENCY:"0"},
      stdio:["ignore","pipe","inherit"]
    });
    for await (const line of require("node:readline").createInterface({input:child.stdout})) {
      if(line.includes("server listening")) break;
    }
    async function login(account){
      return (await (await fetch("http://127.0.0.1:20019/login?account="+account)).json()).id;
    }
    assert.deepEqual(await Promise.all(["Shogun","newbie","NEWBIE"].map(login)),[10001,10002,10002]);
    ws=new WebSocket("ws://127.0.0.1:20019/");
    ws.binaryType="arraybuffer";
    await once(ws,"open");
    return request("LoginNode",{logicToken:"test"});
  }
  function request(type,data){
    const bytes=Logic["CS_"+type].encode(data).finish();
    const packet=Buffer.alloc(6+bytes.length);
    packet.writeUInt32BE(packet.length);
    packet.writeUInt16BE(Logic.ERequestTypes["ECS_"+type],4);
    packet.set(bytes,6);
    return new Promise((resolve,reject)=>{
      let map;
      ws.onclose=()=>reject(Error("Disconnected"));
      ws.onmessage=e=>{
        const b=Buffer.from(e.data), id=b.readUInt16BE(4);
        if(id===5)map=PlayerDbDataProto.RogueLikeInfoProto.decode(b.subarray(6)).RogueLikeMap;
        if(id===Logic.ERequestTypes.ESC_Login || id===Logic.ERequestTypes.ESC_RogueLikeRet)resolve(map);
      };
      ws.send(packet);
    });
  }
  await connect();
  const map=await request("RogueLikeEnterMap",{EnterMap:{ChapterId:2,ChapterLevel:1,Seed:112233,costKey:1,InitNode:{Location:3}}});
  const common={chapterId:2,RogueLikeVersion:map.Version};
  const node={Location:20004,Event:{EventId:200073,LocationExports:[220015]}};
  await request("RogueLikeEnterNode",{...common,EnterNode:{NewNode:node}});
  await request("RogueLikeTrigger",{...common,TriggerNodeOnce:{CurNode:node,NowToyTops:[{hp:2317}]}});
  const saved=(await store.load(10001)).state;
  assert.equal(saved.rogueMap.PlayerStatus.Location,20004);
  const slots=["topParts","midParts","botParts"];
  for(const part of slots) {
    const inventory=new Map(saved[part]);
    for(const [id,item] of state[part]){
      assert.equal(inventory.get(id)?.Level,item.Level);
      assert.ok(inventory.get(id).Piece>=item.Piece);
    }
  }
  await stop();
  const resumed=await connect();
  assert.equal(resumed.Version,map.Version);
  assert.equal(resumed.RandomSeed,112233);
  assert.equal(resumed.Nodes.find(n=>n.idx===20004).val.Status,3);
  assert.equal(resumed.PlayerStatus.ToyTops[0].val.HP,2317);
  const restored=(await store.load(10001)).state;
  assert.deepEqual(restored.rogueLevelProcess,[[1,1]]);
  for(const part of slots)assert.deepEqual(restored[part],saved[part]);
  // A concurrent save must block a stale session's give-up before any success reply.
  const latest=await store.load(10001);
  await store.checkpoint(latest.state,latest.revision);
  await assert.rejects(request("RogueLikeMiscOpr",{...common,MiscOpr:{OprType:2}}),/Disconnected/);
  assert.equal((await store.load(10001)).state.rogueMap.Version,map.Version);
  let next=await store.load(10002);
  for(let i=0;i<22;i++)next.revision=await store.checkpoint(next.state,next.revision);
  const count=await store.transaction(async db=>db.query(
    "SELECT count(*)::int AS n FROM spiral_warrior.save_revisions WHERE player_id=10002"));
  assert.equal(count.rows[0].n,20);
  await assert.rejects(store.checkpoint(next.state,"1"),{code:"STALE_SAVE"});
});
