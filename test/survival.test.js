const {test} = require("node:test");
const assert = require("node:assert/strict");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const {Logic, PlayerDbDataProto} = require("../server/proto");

const realTime = process.env.TEST_SURVIVAL_TIMERS === "1";
test("Survival advances four stages, settles once and supports repeat entry", {timeout:realTime ? 135000 : 12000}, async t => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "sw-arena-"));
  const startServer = () => spawn(process.execPath, [require.resolve("../server/server.js")], {
    env: {...process.env,DATABASE_URL:"",REQUIRE_DATABASE:"0", PORT:"20017", SINGLE_PORT:"1", SAVE_FILE:path.join(dir,"player.json"), RESET_SAVE:"0", UNLIMITED_CURRENCY:"0", RENDER_GIT_COMMIT:"test-revision"},
    stdio:["ignore","pipe","inherit"]
  });
  let ws, child;
  async function stopServer() {
    ws?.close();
    if (child.exitCode === null && !child.signalCode) {
      const done = once(child,"exit");
      child.kill();
      await done;
    }
  }
  t.after(async () => {
    await stopServer();
    for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir,name));
    fs.rmdirSync(dir);
  });
  async function connect() {
    child = startServer();
    for await (const line of require("node:readline").createInterface({input:child.stdout})) {
      if (line.includes("server listening")) break;
    }
    ws = new WebSocket("ws://"+host);
    ws.binaryType = "arraybuffer";
    await once(ws,"open");
  }
  const host = "127.0.0.1:20017";
  await connect();
  const types = Logic.ERequestTypes;
  function send(id, body=Buffer.alloc(0)) {
    const packet = Buffer.alloc(body.length+6);
    packet.writeUInt32BE(packet.length);
    packet.writeUInt16BE(id,4);
    packet.set(body,6);
    ws.send(packet);
  }
  function until(id, count=1) {
    const replies=[];
    return new Promise(resolve => {
      ws.onmessage = event => {
        const buf=Buffer.from(event.data);
        const type=buf.readUInt16BE(4);
        replies.push([type,buf.subarray(6)]);
        if (type===id && --count===0) resolve(replies);
      };
    });
  }
  const login=until(types.ESC_Login);
  send(types.ECS_LoginNode,Logic.CS_LoginNode.encode({logicToken:"test"}).finish());
  await login;
  const ready=until(types.ESC_BoutOpr,2);
  const start=Logic.E_BoutOpr.E_RACE_ROBOT_GAME;
  send(types.ECS_BoutOpr,Logic.CS_BoutOpr.encode({boutOpr:start,raceType:3,param1:1}).finish());
  const replies=await ready;
  const race=PlayerDbDataProto.RaceProto.decode(replies.find(([id])=>id===4)[1]);
  assert.equal(race.RaceType,3);
  assert.deepEqual(race.RacePlayers.map(p=>p.idx),[0,1,2]);
  const slots=new Map(require("../server/data/TopPartData.json").Items.map(row=>[row.Id,row.location]));
  for (const {idx,val} of race.RacePlayers) {
    const parts=new Map(val.ToyTopList.map(p=>[p.idx,p.val.PartAs]));
    assert.equal(parts.size,9,"duplicate or missing part at chair "+idx);
    for (const top of [1,2,3]) {
      const locations=[...parts].filter(([,n])=>n===top).map(([id])=>slots.get(id));
      assert.deepEqual(locations.sort(),[0,1,2]);
    }
  }
  assert.equal(race.BoutList[0].val.BoutPlayers.length,3);
  for (const chair of race.BoutList[0].val.BoutPlayers) {
    assert.equal(chair.val.ToyTopIdx,1);
  }
  const lobby=Logic.SC_BoutOpr.decode(replies.at(-2)[1]);
  assert.equal(lobby.boutOpr,Logic.E_BoutOpr.E_MPO_WAITING_OTHER_OVER);
  assert.equal(lobby.param1+80,81);
  assert.equal(Logic.SC_BoutOpr.decode(replies.at(-1)[1]).boutOpr,start);
  const op = Logic.E_BoutOpr;
  const Equipments = [0,0,0,4001,4001,4001,0,0,0];
  const [report] = await exchange(op.E_MPO_REPORT_EQUIPMENT,{Equipments});
  assert.equal(report.boutOpr,op.E_MPO_REPORT_EQUIPMENT);
  async function choose(param1,param2,RaceStep=1,expectedGrid=Array(9).fill(0)) {
    const [begin,packets] = await exchange(op.E_BOUT_BEGIN,{param1,param2,RaceStep});
    assert.equal(begin.boutOpr,op.E_BOUT_BEGIN);
    assert.equal(packets[0][0],4);
    const updated = PlayerDbDataProto.RaceProto.decode(packets[0][1]);
    assert.equal(updated.RaceStep,RaceStep);
    assert.deepEqual(updated.RacePlayers[0].val.Equipments.map(e=>e.val),expectedGrid);
    return updated.BoutList[0].val.BoutPlayers.map(p=>p.val.ToyTopIdx);
  }
  const save = path.join(dir,"player.json");
  const snapshot = () => fs.existsSync(save) ? fs.readFileSync(save,"utf8") : null;
  const before = snapshot();
  async function reconnect(reLoginKey = 1) {
    const checkpoint = JSON.parse(snapshot()).survival;
    await stopServer();
    await connect();
    const login = until(types.ESC_Login);
    send(types.ECS_LoginNode,Logic.CS_LoginNode.encode({logicToken:"test",reLoginKey}).finish());
    const restored = (await login).find(([id])=>id===4)[1];
    if (checkpoint && reLoginKey) {
      assert.equal(restored.toString("base64"),checkpoint.race);
      assert.deepEqual(JSON.parse(snapshot()).survival,checkpoint);
    } else {
      assert.equal(Number(PlayerDbDataProto.RaceProto.decode(restored).RaceID),0);
      assert.equal(JSON.parse(snapshot()).survival,undefined);
    }
  }
  await reconnect();
  const rounds = [];
  for (const [round,winner] of [0,2,0].entries()) {
    const slot = [3,2,1][round];
    const selected = await choose(round,slot,1,Equipments);
    assert.equal(selected[0],slot);
    rounds.push(selected);
    if (!round) {
      await reconnect();
      assert.deepEqual(await choose(0,1,1,Equipments),selected);
    }
    const playing = snapshot();
    const end = until(types.ESC_BoutOpr);
    send(types.ECS_BoutOpr,Logic.CS_BoutOpr.encode({
      boutOpr:Logic.E_BoutOpr.E_BOUT_END,raceType:3,param1:round,param2:winner,RaceStep:1
    }).finish());
    const packets = await end;
    assert.equal(packets.length,1,"no player update for an intermediate round");
    const result = Logic.SC_BoutOpr.decode(packets[0][1]);
    assert.equal(result.WinChair,winner);
    assert.equal(result.RaceReward,null);
    assert.equal(snapshot(),playing);
  }
  for (const chair of [0,1,2]) assert.deepEqual(rounds.map(r=>r[chair]).sort(),[1,2,3]);
  function request(boutOpr, fields = {}) {
    send(types.ECS_BoutOpr, Logic.CS_BoutOpr.encode({raceType:3,boutOpr,...fields}).finish());
  }
  async function exchange(boutOpr, fields, count = 1) {
    const pending = until(types.ESC_BoutOpr,count);
    request(boutOpr,fields);
    const packets = await pending;
    return [Logic.SC_BoutOpr.decode(packets.at(-1)[1]), packets];
  }
  const endFields = {RaceID:race.RaceID,param1:0,param2:0};
  async function expectSearchEnd(remaining) {
    for (;;) {
      const packets = await until(types.ESC_BoutOpr);
      const event = Logic.SC_BoutOpr.decode(packets.at(-1)[1]);
      if (event.boutOpr === op.E_MPO_NOTIFY_REPORT_EQUIPMENT) return;
      assert.equal(event.boutOpr,op.E_MPO_WAITING_OTHER_OVER);
      assert.equal(event.param1,remaining);
    }
  }
  for (const [index,remaining] of [27,9,3].entries()) {
    const RaceStep = index + 1;
    const [win] = await exchange(op.E_RACE_END,{...endFields,RaceStep});
    assert.equal(win.RaceReward,null);
    if (index === 0) {
      await reconnect();
      const [retry] = await exchange(op.E_RACE_END,{...endFields,RaceStep});
      assert.deepEqual(retry,win);
    }
    const [waiting,packets] = await exchange(op.E_MPO_NEXT_STEP_RACE,{RaceStep});
    assert.equal(waiting.boutOpr,op.E_MPO_WAITING_OTHER_OVER);
    assert.equal(waiting.param1,remaining);
    const next = PlayerDbDataProto.RaceProto.decode(packets.find(([id])=>id===4)[1]);
    assert.equal(String(next.RaceID),String(race.RaceID));
    assert.equal(next.RaceStep,RaceStep+1);
    assert.equal(next.RacePlayers.length,3);
    assert.equal(next.BoutList[0].idx,next.RaceStep);
    if (index === 0) await reconnect();
    request(op.E_MPO_NEXT_STEP_RACE,{RaceStep});
    if (index === 0) {
      // Simulate a scene that missed the first count during loading.
      const packets = await until(types.ESC_BoutOpr);
      const refresh = Logic.SC_BoutOpr.decode(packets.at(-1)[1]);
      assert.equal(refresh.boutOpr,op.E_MPO_WAITING_OTHER_OVER);
      assert.equal(refresh.param1,remaining);
      if (realTime) await expectSearchEnd(remaining);
    }
    await exchange(op.E_MPO_REPORT_EQUIPMENT,{RaceStep:next.RaceStep});
    assert.equal((await choose(0,3,next.RaceStep))[0],3);
    const state = JSON.parse(snapshot());
    assert.equal(state.survival.step,next.RaceStep);
    assert.equal(state.gold,JSON.parse(before).gold);
    assert.deepEqual(state.raceHistory,JSON.parse(before).raceHistory);
  }
  const final = {...endFields,RaceStep:4};
  const [result] = await exchange(op.E_RACE_END,final);
  assert.ok(result.RaceReward);
  assert.equal(result.param1,1);
  const history = () => new Map(JSON.parse(snapshot()).raceHistory).get(3);
  assert.equal(history().Win,1);
  assert.equal(history().FinalRace,1);
  const settled = snapshot();
  assert.equal(JSON.parse(settled).survival,undefined);
  assert.equal(JSON.parse(settled).gold,50400);
  const boxes = snapshot => new Map(JSON.parse(snapshot).defaultItems).get(1228025907) || 0;
  assert.equal(boxes(settled),boxes(before)+1);
  assert.equal(new Map(JSON.parse(settled).currency).get(1227895094),500);
  await reconnect();
  request(op.E_RACE_END,final);
  const [restart] = await exchange(start,{param1:1},2);
  assert.equal(restart.boutOpr,start);
  assert.equal(JSON.parse(snapshot()).gold,JSON.parse(settled).gold);
  if (realTime) await expectSearchEnd();
  await exchange(op.E_MPO_REPORT_EQUIPMENT,{RaceStep:1});
  await choose(0,2);
  const [loss] = await exchange(op.E_MPO_EARLY_DEATH,{RaceStep:1,param1:1,param2:2});
  assert.equal(loss.boutOpr,op.E_RACE_END);
  assert.equal(loss.WinChair,2);
  assert.equal(history().Lose,1);
  assert.equal(history().Win,1);
  assert.equal(history().FinalRace,1);
  const levelBonus = level => require("../server/data/LevelOpen.json").Items
    .find(row=>row.Id===level).ObtainLimitedItems.find(item=>item.ID===1227894833).Num;
  assert.equal(JSON.parse(snapshot()).level,6);
  assert.equal(JSON.parse(snapshot()).exp,335);
  assert.equal(JSON.parse(snapshot()).gold,50450+levelBonus(5));
  await exchange(start,{param1:1,param2:1},2);
  await exchange(op.E_MPO_REPORT_EQUIPMENT,{RaceStep:1});
  await choose(0,1);
  request(op.E_RACE_END,{...endFields,RaceStep:1});
  const [defeat] = await exchange(op.E_RACE_END,{RaceStep:1,param1:0,param2:2});
  assert.ok(defeat.RaceReward,"stage winner determines the result even when the last bout was won");
  assert.equal(history().Lose,2);
  assert.equal(JSON.parse(snapshot()).level,7);
  assert.equal(JSON.parse(snapshot()).gold,50650+levelBonus(5)+levelBonus(6));
  assert.equal(history().Win,1);
  await exchange(start,{param1:1},2);
  await reconnect(0);
  assert.equal(JSON.parse(snapshot()).gold,50650+levelBonus(5)+levelBonus(6));
  assert.equal(JSON.parse(snapshot()).level,7);
  assert.equal(JSON.parse(snapshot()).exp,535);
  assert.equal(history().Lose,2);
  const health=async ()=>(await fetch("http://"+host+"/health")).json();
  const status = await health();
  assert.equal(status.revision,"test-revision");
  assert.equal(status.survivalCheckpoints,true);
  const notice = await (await fetch("http://"+host+"/update/NoticeEng.txt")).text();
  assert.match(notice,/Survival Mode/);
  assert.doesNotMatch(notice,/127\.0\.0\.1/);
  assert.equal((await health()).lastUnhandledProto,null);
  const marker=until(types.ESC_GlobalAllTaskDetail);
  send(65534);
  send(types.ECS_GlobalAllTaskDetail);
  await marker;
  assert.equal((await health()).lastUnhandledProto,65534);
});
