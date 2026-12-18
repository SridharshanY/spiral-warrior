const {test} = require("node:test");
const assert = require("node:assert/strict");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const {Logic, PlayerDbDataProto} = require("../server/proto");

test("Adventure survives battle, restart, reward choice and re-entry", {timeout:15000}, async t => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "sw-adventure-"));
  const save = path.join(dir,"player.json");
  let child, ws, map, keys;
  async function stop() {
    ws?.close();
    if (child && child.exitCode === null && !child.signalCode) {
      const done = once(child,"exit");
      child.kill();
      await done;
    }
  }
  t.after(async () => { await stop(); fs.unlinkSync(save); fs.rmdirSync(dir); });
  async function connect() {
    child = spawn(process.execPath,[require.resolve("../server/server.js")],{
      env:{...process.env,PORT:"",HTTP_PORT:"20014",WS_PORT:"20015",SINGLE_PORT:"0",SAVE_FILE:save,RESET_SAVE:"0"},
      stdio:["ignore","pipe","inherit"]
    });
    for await (const line of require("node:readline").createInterface({input:child.stdout})) {
      if (line.includes("WS server listening")) break;
    }
    ws = new WebSocket("ws://127.0.0.1:20015/");
    ws.binaryType = "arraybuffer";
    await once(ws,"open");
    await request("LoginNode",{logicToken:"test"});
  }
  function request(name, data) {
    const body = Logic["CS_"+name].encode(data).finish();
    const packet = Buffer.alloc(6+body.length);
    packet.writeUInt32BE(packet.length);
    packet.writeUInt16BE(Logic.ERequestTypes["ECS_"+name],4);
    packet.set(body,6);
    return new Promise(resolve=>{
      ws.onmessage = e=>{
        const b=Buffer.from(e.data), id=b.readUInt16BE(4), payload=b.subarray(6);
        if(id===5) map=PlayerDbDataProto.RogueLikeInfoProto.decode(payload).RogueLikeMap;
        if(id===1) keys=PlayerDbDataProto.PlayerDataProto.decode(payload).RogueLikeItem.KeyNum;
        if(id===Logic.ERequestTypes.ESC_Login) resolve();
        if(id===Logic.ERequestTypes.ESC_RogueLikeRet) resolve(Logic.SC_RogueLikeRet.decode(payload).code);
      };
      ws.send(packet);
    });
  }
  const enter=Seed=>request("RogueLikeEnterMap",{EnterMap:{ChapterId:1,ChapterLevel:1,Seed,costKey:1,InitNode:{Location:3}}});
  const node=(Location,EventId)=>({Location,Event:{EventId}});
  const visit=NewNode=>request("RogueLikeEnterNode",{chapterId:1,RogueLikeVersion:map.Version,EnterNode:{NewNode}});
  const win=(n,choices,all=0)=>request("RogueLikeTrigger",{chapterId:1,RogueLikeVersion:map.Version,
    TriggerNodeOnce:{CurNode:{Location:n.Location,Event:{...n.Event,LocationExports:choices}},TriggerAllNode:all,NowToyTops:[{hp:1234}]}});
  const status=()=>map.Nodes.find(n=>n.idx===10003).val.Status;
  await connect();
  await enter(12345);
  const version=map.Version, paid=keys, battle=node(10003,100001);
  await visit(battle);
  assert.equal(await win(battle,[101,102,103]),31);
  assert.equal(status(),2);
  await stop();
  await connect();
  assert.equal(status(),2);
  assert.equal(map.PlayerStatus.ToyTops[0].val.HP,1234);
  await enter(98765);
  assert.equal(map.RandomSeed,12345);
  assert.equal(map.Version,version);
  assert.equal(keys,paid);
  assert.equal(await win(battle,[101,102,103]),33);
  assert.equal(status(),2);
  assert.equal(await win(battle,[101],1),31);
  await visit(battle);
  assert.equal(status(),3);
  const next=node(20002,100002);
  await visit(next);
  await win(next,[102]);
  assert.equal(map.PlayerStatus.Location,20002);
  assert.equal(status(),3);
  const boss=node(30003,100245);
  await visit(boss);
  await win(boss,[],1);
  assert.equal(map.Version,0);
});
