const {test} = require("node:test");
const assert = require("node:assert/strict");
const {spawn, spawnSync} = require("node:child_process");
const {once} = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const {Logic, PlayerDbDataProto} = require("../server/proto");

test("Adventure survives battle, restart, reward choice and re-entry", {timeout:15000}, async t => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "sw-adventure-"));
  const save = path.join(dir,"player.json");
  let child, ws, map, keys, forgeTime, wallet, result;
  async function stop() {
    ws?.close();
    if (child && child.exitCode === null && !child.signalCode) {
      const done = once(child,"exit");
      child.kill();
      await done;
    }
  }
  t.after(async () => {
    await stop();
    for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir,name));
    fs.rmdirSync(dir);
  });
  async function connect() {
    child = spawn(process.execPath,[require.resolve("../server/server.js")],{
      env:{...process.env,DATABASE_URL:"",REQUIRE_DATABASE:"0",PORT:"",HTTP_PORT:"20014",WS_PORT:"20015",SINGLE_PORT:"0",SAVE_FILE:save,RESET_SAVE:"0",UNLIMITED_CURRENCY:"0"},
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
        if(id===1) {
          const player=PlayerDbDataProto.PlayerDataProto.decode(payload);
          keys=player.RogueLikeItem.KeyNum;
          forgeTime=player.RogueLikeItem.ForgeTime;
          wallet=new Map(player.BaseInfo.Currency.map(({idx,val})=>[idx,val]));
        }
        if(id===Logic.ERequestTypes.ESC_Login) resolve();
        if(id===Logic.ERequestTypes.ESC_RogueLikeRet) {
          result=Logic.SC_RogueLikeRet.decode(payload);
          resolve(result.code);
        }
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
  const clientEpoch = Date.parse("2018-01-01T00:00:00+08:00")/1000;
  const beforeEntry = Math.floor(Date.now()/1000);
  await enter(12345);
  assert.ok(forgeTime+clientEpoch>=beforeEntry && forgeTime+clientEpoch<=Math.floor(Date.now()/1000),
    "the Adventure key timer must begin at entry in the client clock");
  const started = forgeTime;
  assert.equal(keys,4);
  const version=map.Version, paid=keys, battle=node(10003,100001);
  await visit(battle);
  const options=[200143,200032,200027];
  const modules=()=>map.PlayerStatus.EventBuff.map(({idx,val})=>[idx,val]);
  assert.equal(await win(battle,options),31);
  assert.deepEqual(modules(),[]);
  assert.equal(status(),2);
  await stop();
  // Interrupted write with a committed primary must keep the primary.
  fs.writeFileSync(save+".tmp", "{");
  await connect();
  assert.equal(status(),2);
  assert.equal(map.PlayerStatus.ToyTops[0].val.HP,1234);
  await enter(98765);
  assert.equal(map.RandomSeed,12345);
  assert.equal(map.Version,version);
  assert.equal(keys,paid);
  assert.equal(forgeTime,started);
  assert.equal(await win(battle,options),33);
  assert.equal(status(),2);
  assert.equal(await win(battle,[200143],1),31);
  assert.deepEqual(modules(),[[4223,1]]);
  const afterReward=JSON.parse(fs.readFileSync(save,"utf8"));
  for (const [id,amount] of [[1227894833,afterReward.gold],[1227894834,afterReward.diamond]]) {
    assert.equal(new Map(afterReward.currency).get(id),amount);
    assert.equal(wallet.get(id),amount);
  }
  await stop();
  const legacy=JSON.parse(fs.readFileSync(save,"utf8"));
  legacy.rogueMap.PlayerStatus.EventBuff=[];
  fs.writeFileSync(save,JSON.stringify(legacy));
  await connect();
  assert.deepEqual(modules(),[[4223,1]]);
  await visit(battle);
  assert.equal(status(),3);
  const saved = () => JSON.parse(fs.readFileSync(save,"utf8"));
  const completed = saved();
  assert.equal(await win(battle,[200143]),33);
  assert.deepEqual(saved(),completed);
  // Revives and item use sync HP without completing another event.
  assert.equal(await request("RogueLikeTrigger",{
    chapterId:1,RogueLikeVersion:version,
    TriggerNodeOnce:{CurNode:{Location:battle.Location},NowToyTops:[{hp:1450}]}
  }),31);
  assert.equal(map.PlayerStatus.ToyTops[0].val.HP,1450);
  assert.equal(saved().gold,completed.gold);
  assert.deepEqual(saved().rogueExploreProg,completed.rogueExploreProg);
  assert.equal(status(),3);
  const next=node(20002,100002);
  await visit(next);
  await win(next,[102]);
  await stop();
  await connect();
  assert.deepEqual(modules(),[[4223,1]]);
  assert.equal(map.PlayerStatus.Location,20002);
  assert.equal(status(),3);
  const station=node(70002,100004);
  await visit(station);
  const upgrade=()=>request("RogueLikeTrigger",{
    chapterId:1,RogueLikeVersion:version,
    TriggerNodeOnce:{CurNode:station,NowToyTops:[{hp:1234},{hp:980,Buffs:[4301]}]}
  });
  assert.equal(await upgrade(),31);
  const stationSave=saved();
  assert.equal(await upgrade(),33);
  assert.deepEqual(saved(),stationSave);
  await stop();
  await connect();
  const tops=map.PlayerStatus.ToyTops;
  assert.equal(tops[0].val.Buffs.length,0);
  assert.deepEqual(tops[1].val.Buffs.map(b=>[b.idx,b.val]),[[4301,1]]);
  assert.deepEqual(modules(),[[4223,1]]);
  const boss=node(80003,100245);
  const drops=[200043,200046,200189,200185];
  boss.Event.LocationExports=drops;
  await visit(boss);
  await stop();
  await connect();
  assert.equal(map.PlayerStatus.Location,80003);
  assert.equal(map.Nodes.find(n=>n.idx===80003).val.Status,1);
  const pieces = (state,slot,id) => new Map(state[slot]).get(id)?.Piece ?? -1;
  const beforeBoss=saved();
  assert.equal(await win(boss,[...drops,200043,200007],0),31);
  const grants=result.Rewards.Items.ItemInfos.map(item=>[item.ID,item.Num]);
  assert.deepEqual(grants.filter(([id])=>id===2007),[[2007,5]]);
  assert.ok(!grants.some(([id])=>id===1194340407));
  assert.equal(map.Version,0);
  const cleared=saved();
  for (const [slot,id] of [["topParts",2007],["midParts",2026]]) {
    assert.equal(pieces(cleared,slot,id),pieces(beforeBoss,slot,id)+5);
  }
  for (const [id,num] of [[1397567537,4],[1397567538,2]]) {
    const count = state => new Map(state.defaultItems).get(id) ?? 0;
    assert.equal(count(cleared)-count(beforeBoss),num);
  }
  assert.equal(new Map(cleared.rogueLevelProcess).get(1),1);
  assert.equal(await win(boss,drops,0),32);
  assert.deepEqual(saved(),cleared);
  await stop();
  await connect();
  assert.equal(map.Version,0);
  const enterSecond=Seed=>request("RogueLikeEnterMap",{EnterMap:{
    ChapterId:2,ChapterLevel:1,Seed,costKey:1,InitNode:{Location:3}
  }});
  assert.equal(await enterSecond(2468),10);
  const secondVersion=map.Version, secondKeys=keys;
  assert.equal(map.ChapterId,2);
  const fightSecond = async (location, id, choices) => {
    const common = {chapterId:2,RogueLikeVersion:secondVersion};
    const battleNode = node(location,id);
    assert.equal(await request("RogueLikeEnterNode",{
      ...common,EnterNode:{NewNode:battleNode}
    }),20);
    assert.equal(await request("RogueLikeTrigger",{...common,TriggerNodeOnce:{
      CurNode:{Location:location,Event:{EventId:id,LocationExports:choices}},
      NowToyTops:[{hp:1100}],clearNextBattleBuff:1
    }}),31);
    assert.equal(map.Version,secondVersion);
    assert.equal(map.PlayerStatus.Location,location);
    assert.equal(map.Nodes.find(n=>n.idx===location).val.Status,3);
  };
  // Jester Kouga encounter captured on Siderium Normal.
  await fightSecond(20004,200073,[220015]);
  // A full exploration flag on a repair event must not clear Siderium.
  const repair = node(30003,200004);
  assert.equal(await request("RogueLikeEnterNode",{
    chapterId:2,RogueLikeVersion:secondVersion,EnterNode:{NewNode:repair}
  }),20);
  assert.equal(await request("RogueLikeTrigger",{
    chapterId:2,RogueLikeVersion:secondVersion,
    TriggerNodeOnce:{CurNode:repair,TriggerAllNode:1}
  }),31);
  assert.equal(map.Version,secondVersion);
  await fightSecond(40002,200002,[102]);
  assert.equal(await win(boss,drops,0),32);
  assert.equal(map.Version,secondVersion);
  await stop();
  await connect();
  assert.equal(await enterSecond(9999),10);
  assert.equal(map.RandomSeed,2468);
  for (const loc of [20004,40002]) {
    assert.equal(map.Nodes.find(n=>n.idx===loc).val.Status,3);
  }
  assert.equal(map.PlayerStatus.Location,40002);
  assert.equal(map.PlayerStatus.ToyTops[0].val.HP,1100);
  assert.equal(map.Version,secondVersion);
  assert.equal(keys,secondKeys);
  assert.equal(new Map(saved().rogueLevelProcess).get(1),1);
  // A Siderium victory must unlock the next chapter even with unexplored nodes.
  const finalNode=node(100003,200066);
  finalNode.Event.LocationExports=[220037];
  const secondRun={chapterId:2,RogueLikeVersion:secondVersion};
  assert.equal(await request("RogueLikeEnterNode",{...secondRun,EnterNode:{NewNode:finalNode}}),20);
  const finishSecond=()=>request("RogueLikeTrigger",{...secondRun,TriggerNodeOnce:{
    CurNode:finalNode,TriggerAllNode:0,NowToyTops:[{hp:800}]
  }});
  assert.equal(await finishSecond(),31);
  assert.equal(map.Version,0);
  assert.ok(result.Rewards.Items.ItemInfos.some(item=>item.ID===1194340665 && item.Num===2));
  const completedSecond=saved();
  assert.equal(new Map(completedSecond.rogueLevelProcess).get(1),2);
  assert.equal(await finishSecond(),32);
  assert.deepEqual(saved(),completedSecond);
  await stop();
  await connect();
  assert.equal(map.Version,0);
  assert.equal(keys,secondKeys);
  assert.equal(new Map(saved().rogueLevelProcess).get(1),2);
  await enter(444);
  const first=map.Version;
  const abandon=RogueLikeVersion=>request("RogueLikeMiscOpr",{
    chapterId:1,RogueLikeVersion,MiscOpr:{OprType:2}
  });
  assert.equal(await abandon(first),60);
  // Simulate a clock moving backwards across a restart. New run IDs still
  // need to be newer than the saved high-water mark.
  await stop();
  const checkpoint=saved();
  assert.equal(checkpoint.lastAdventureVersion,first);
  checkpoint.lastAdventureVersion=first+10;
  fs.writeFileSync(save,JSON.stringify(checkpoint));
  await connect();
  await enter(555);
  assert.ok(map.Version>checkpoint.lastAdventureVersion);
  const fresh=saved();
  assert.equal(await abandon(first),32);
  assert.equal(map.RandomSeed,555);
  assert.deepEqual(saved(),fresh);
  assert.equal(await abandon(map.Version),60);
  assert.equal(map.Version,0);
  await stop();
  const backup=fs.readFileSync(save+".bak","utf8");
  assert.equal(JSON.parse(backup).rogueMap.RandomSeed,555);
  fs.writeFileSync(save,"{broken");
  await connect();
  assert.equal(map.RandomSeed,555);
  assert.equal(fs.readFileSync(save,"utf8"),backup);
  const invalid=fs.readdirSync(dir).find(name=>name.includes(".invalid-"));
  assert.equal(fs.readFileSync(path.join(dir,invalid),"utf8"),"{broken");
  await stop();
  fs.renameSync(save,save+".tmp");
  fs.writeFileSync(save+".bak",JSON.stringify({...JSON.parse(backup),id:10002}));
  await connect();
  assert.equal(map.RandomSeed,555);
  await stop();
  fs.writeFileSync(save,"{bad");
  fs.writeFileSync(save+".tmp","{partial");
  const failed=spawnSync(process.execPath,[require.resolve("../server/server.js")],{
    env:{...process.env,DATABASE_URL:"",REQUIRE_DATABASE:"0",SAVE_FILE:save,RESET_SAVE:"0",PORT:"0"},timeout:3000,encoding:"utf8"
  });
  assert.match(failed.stderr,/No valid save/);
  assert.equal(fs.readFileSync(save,"utf8"),"{bad");
});
