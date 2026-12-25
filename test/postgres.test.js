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
  let child,ws,player,playerInfo;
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
  fs.writeFileSync(save,JSON.stringify({...state,rogueMap:{Version:0},rogueLevelProcess:[[1,1]],
    defaultItems:[...state.defaultItems,[1196634161,39],[1196634162,40]],
    claimedExchanges:[[1,1],[1346777137,1],[100,1],[1093677105,1],[1093677875,1],[1093678384,1]],
    rogueExploreDone:[100000],rogueExploreProg:[[100023,7]]}));
  assert.equal(await importSaves(store,dir),1);
  await assert.rejects(importSaves(store,dir),{code:"42P06"});
  const first = await store.load(10001);
  const writes = await Promise.allSettled([1,2].map(()=>store.checkpoint(first.state,first.revision)));
  assert.equal(writes.filter(r=>r.status==="fulfilled").length,1);
  assert.ok(["23505","STALE_SAVE"].includes(writes.find(r=>r.status==="rejected").reason.code));
  async function connect(secure=false){
    child=spawn(process.execPath,[require.resolve("../server/server")],{
      env:{...process.env,PORT:"20019",DATABASE_URL:target.href,REQUIRE_DATABASE:"1",SAVE_FILE:"",RESET_SAVE:"0",UNLIMITED_CURRENCY:"1",GRANT_ALL_ITEMS:"1",LOCAL_TEST_LOGIN:secure?"0":"1"},
      stdio:["ignore","pipe","inherit"]
    });
    for await (const line of require("node:readline").createInterface({input:child.stdout})) {
      if(line.includes("server listening")) break;
    }
    async function login(account){
      return (await (await fetch("http://127.0.0.1:20019/login?account="+account)).json()).id;
    }
    let logicToken = "test";
    if (secure) {
      const get = async (route, key="a") => (await fetch("http://127.0.0.1:20019/"+route,
        {headers:{"X-Spiral-Key":key.repeat(64)}})).text();
      assert.equal(await login("Shogun"),undefined);
      assert.equal(JSON.parse(await get("login?account=Shogun")).id,undefined);
      assert.equal(JSON.parse(await get("auth/es?account=10001")).code,"account_unavailable");
      assert.equal(JSON.parse(await get("login?account=newbie")).id,10002);
      assert.equal(JSON.parse(await get("login?account=newbie","b")).id,undefined);
      assert.equal(JSON.parse(await get("auth/es?account=10002","b")).code,"account_unavailable");
      logicToken=await get("auth/es?account=10002");
    } else assert.deepEqual(await Promise.all(["Shogun","newbie","NEWBIE"].map(login)),[10001,10002,10002]);
    ws=new WebSocket("ws://127.0.0.1:20019/");
    ws.binaryType="arraybuffer";
    await once(ws,"open");
    return request("LoginNode",{logicToken});
  }
  let record;
  function request(type,data){
    const bytes=Logic["CS_"+type].encode(data).finish();
    const packet=Buffer.alloc(6+bytes.length);
    packet.writeUInt32BE(packet.length);
    packet.writeUInt16BE(Logic.ERequestTypes["ECS_"+type],4);
    packet.set(bytes,6);
    return new Promise((resolve,reject)=>{
      let map;
      const replies=[];
      ws.onclose=()=>reject(Error("Disconnected"));
      ws.onmessage=e=>{
        const b=Buffer.from(e.data), id=b.readUInt16BE(4);
        if(id===Logic.ERequestTypes.ESC_AchievementOpr){
          resolve([Logic.SC_AchievementOpr.decode(b.subarray(6)).code,
            replies.includes(Logic.ERequestTypes.ESC_GetItems)]);
          return;
        }
        if(id===Logic.ERequestTypes.ESC_ShopOpr){
          resolve(Logic.SC_ShopOpr.decode(b.subarray(6)).shopOprRet);
          return;
        }
        if(id===Logic.ERequestTypes.ESC_Lottery){
          resolve(Logic.SC_Lottery.decode(b.subarray(6)).code);
          return;
        }
        if(id===Logic.ERequestTypes.ESC_LightRank){
          resolve(Logic.SC_LightRank.decode(b.subarray(6)).rank);
          return;
        }
        if(id===Logic.ERequestTypes.ESC_InformationOpr && type==="InformationOpr"){
          const reply=Logic.SC_InformationOpr.decode(b.subarray(6));
          resolve(reply.OprType===22 ? reply.code : reply.ItemID);
          return;
        }
        if(id===Logic.ERequestTypes.ESC_QueryDisPlayInfo){
          resolve(Logic.SC_QueryDisPlayInfo.decode(b.subarray(6)).DisplayInfos);
          return;
        }
        if(id===1)player=PlayerDbDataProto.PlayerDataProto.decode(b.subarray(6));
        if(id===2)playerInfo=PlayerDbDataProto.PlayerInfoProto.decode(b.subarray(6));
        replies.push(id);
        if(id===5){
          const info=PlayerDbDataProto.RogueLikeInfoProto.decode(b.subarray(6));
          map=info.RogueLikeMap;
          record=info.RogueLikeRecord;
        }
        if(id===Logic.ERequestTypes.ESC_TaskExchangeOpr){
          resolve([Logic.SC_TaskExchangeOpr.decode(b.subarray(6)).TaskExchangeOpr,replies]);
          return;
        }
        if(id===Logic.ERequestTypes["ESC_"+type])resolve(map);
        if(id===Logic.ERequestTypes.ESC_Login || id===Logic.ERequestTypes.ESC_RogueLikeRet)resolve(map);
      };
      ws.send(packet);
    });
  }
  await connect();
  const base=player.BaseInfo;
  const catalog=require("../server/data/Item.json").Items.filter(i=>!i.Delete);
  for(const [type,field] of [[0,"TopPartList"],[1,"MidPartList"],[2,"BotPartList"],
    [9,"HeadIcons"],[10,"TrySkin"],[11,"Emitters"],[18,"Expressions"],[26,"HeadFrames"],[27,"Scenes"]]){
    const expected=catalog.filter(item=>item.itemType===type).map(item=>item.ItemId);
    assert.deepEqual(new Set(base[field].map(item=>item.idx)),new Set(expected));
  }
  const wallet=new Map(base.Currency.map(({idx,val})=>[idx,val]));
  for(const currency of catalog.filter(i=>[3,4,25].includes(i.itemType)))assert.ok(wallet.get(currency.ItemId)>=999999);
  assert.deepEqual(new Map((await store.load(10001)).state.currency),wallet);
  assert.equal(base.Level,state.level);
  const caps=require("../server/data/EquipmentCaps.json");
  for (const field of ["TopPartList","MidPartList","BotPartList"]) {
    assert.ok(base[field].every(entry=>entry.val.Level===15));
  }
  for (const {idx,val} of base.Emitters) assert.equal(val.ItemParam,caps.emitterStars[idx]);
  assert.equal(base.KernInfo.Idx2Kern.length,17);
  assert.ok(base.KernInfo.Idx2Kern.every(k=>k.val.Star===6 && k.val.Exp===55100));
  const capped=await store.load(10001);
  await request("ItemOpr",{itemOpr:1,itemKey:2001});
  assert.deepEqual(await store.load(10001),capped);
  assert.equal(base.DefaultItems.find(entry=>entry.idx===1196634161).val,39);
  const flags=()=>new Map(player.BaseInfo.TaskExchangeRet.map(({idx,val})=>[idx,Number(val)]));
  assert.equal(flags().get(12),1);
  assert.equal(flags().get(10),1);
  assert.equal(flags().get(36),2**49+2**32+1);
  const chapterTasks=record.ChapterRecords.find(r=>r.idx===1).val.Tasks;
  assert.equal(chapterTasks.find(t=>t.idx===100000).val.RewardTime,1);
  assert.equal(chapterTasks.find(t=>t.idx===100023).val.Process,7);
  const claim=ExchangeID=>request("TaskExchangeOpr",{ExchangeID});
  const {ESC_TaskExchangeOpr:ack,ESC_GetItems:popup}=Logic.ERequestTypes;
  assert.deepEqual(await claim(100),[3,[1,ack]]);
  assert.deepEqual(await claim(101),[2,[ack]]);
  assert.deepEqual(await store.load(10001),capped);
  assert.deepEqual(await claim(200),[3,[1,popup,ack]]);
  assert.deepEqual(await claim(201),[3,[1,popup,ack]]);
  assert.equal(flags().get(13),3);
  const granted=await store.load(10001);
  assert.deepEqual(await claim(200),[3,[1,ack]]);
  assert.deepEqual(await store.load(10001),granted);
  await request("DailyReward",{dayIdx:1});
  const reward=await store.load(10001);
  assert.equal(reward.state.gold,base.Gold+1000);
  await request("DailyReward",{dayIdx:1});
  assert.deepEqual(await store.load(10001),reward);
  await request("ItemOpr",{itemOpr:6,itemKey:2001,param1:1});
  const race={raceType:5,param1:0,RaceID:1001,boutOpr:Logic.E_BoutOpr.E_RACE_END};
  await request("BoutOpr",{...race,boutOpr:Logic.E_BoutOpr.E_BOUT_END});
  assert.equal((await store.load(10001)).state.gold,reward.state.gold);
  await request("BoutOpr",race);
  const win=await store.load(10001);
  await request("BoutOpr",race);
  assert.deepEqual(await store.load(10001),win);
  await request("BoutOpr",{...race,RaceID:1002});
  assert.equal(player.BaseInfo.Level,6);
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
      assert.equal(inventory.get(id)?.Level,15);
      assert.ok(inventory.get(id).Piece>=item.Piece);
    }
  }
  await stop();
  const resumed=await connect();
  assert.equal(flags().get(12),1);
  assert.equal(flags().get(13),3);
  assert.deepEqual(await claim(201),[3,[1,ack]]);
  assert.equal(resumed.Version,map.Version);
  assert.equal(resumed.RandomSeed,112233);
  assert.equal(resumed.Nodes.find(n=>n.idx===20004).val.Status,3);
  assert.equal(resumed.PlayerStatus.ToyTops[0].val.HP,2317);
  const restored=(await store.load(10001)).state;
  assert.deepEqual(restored.kerns,saved.kerns);
  assert.deepEqual(restored.emitterStars,caps.emitterStars);
  assert.equal(restored.level,6);
  assert.equal(restored.exp,335);
  assert.equal(restored.profile.dailyGames,2);
  assert.equal(restored.profile.loginDays,1);
  assert.equal(new Map(restored.earnedItems).get(1279481168),2);
  await request("BoutOpr",race);
  assert.deepEqual((await store.load(10001)).state,restored);
  assert.equal(new Map(restored.topParts).get(2001).CurSkin,1);
  assert.equal(new Map(restored.dailyRewardDays).get(1),1);
  assert.deepEqual(restored.earnedItems,saved.earnedItems);
  assert.deepEqual(restored.currency,saved.currency);
  assert.deepEqual(restored.rogueLevelProcess,[[1,1]]);
  for(const part of slots)assert.deepEqual(restored[part],saved[part]);
  // A concurrent save must block a stale session's give-up before any success reply.
  const latest=await store.load(10001);
  await store.checkpoint(latest.state,latest.revision);
  await assert.rejects(request("RogueLikeMiscOpr",{...common,MiscOpr:{OprType:2}}),/Disconnected/);
  assert.equal((await store.load(10001)).state.rogueMap.Version,map.Version);
  let next=await store.load(10002);
  assert.equal(next.state.level,1);
  assert.equal(next.state.gold,0);
  assert.equal(next.state.diamond,0);
  assert.equal(next.state.guideStep,0);
  assert.equal(next.state.topParts.length,3);
  // The wire revision is a string, but latest-save ordering must be numeric.
  assert.ok(Number(next.revision)<10);
  for(let i=Number(next.revision)+1;i<=100;i++){
    next.state.exp=i;
    next.revision=await store.checkpoint(next.state,next.revision);
    if (i===10 || i===100) {
      const latest=await store.load(10002);
      assert.equal(latest.revision,String(i));
      assert.equal(latest.state.exp,i);
    }
  }
  const count=await store.transaction(async db=>db.query(
    "SELECT count(*)::int AS n FROM spiral_warrior.save_revisions WHERE player_id=10002"));
  assert.equal(count.rows[0].n,20);
  await assert.rejects(store.checkpoint(next.state,"1"),{code:"STALE_SAVE"});
  await stop();
  next.state.exp=0;
  await store.checkpoint(next.state,next.revision);
  const owner = await store.load(10001);
  await connect(true);
  assert.equal(player.BaseInfo.Level,1);
  assert.equal(player.BaseInfo.Emitters.length,1);
  assert.equal(player.BaseInfo.TopPartList.length,3);
  assert.equal(player.BaseInfo.Gold,0);
  const guide = {raceType:1,boutOpr:Logic.E_BoutOpr.E_RACE_GUIDE_WIN};
  await request("BoutOpr",guide);
  assert.equal(player.BaseInfo.Level,2);
  assert.equal(player.BaseInfo.Gold,20000);
  await request("BoutOpr",guide);
  await stop();
  await connect(true);
  assert.equal(player.BaseInfo.Exp,5);
  assert.equal(playerInfo.ObtainItemLimitedNum.find(x=>x.idx===1227894833).val,20000);
  assert.equal(player.Daily.ObtainItemNum.find(x=>x.idx===1227894833).val,0);
  assert.equal(player.BaseInfo.Gold,20000);
  assert.equal(player.BaseInfo.Level,2);
  const api = async (path,key,extra={}) => {
    const response = await fetch("http://127.0.0.1:20019/"+path,{
      method:path.startsWith("account/")?"POST":"GET",
      headers:{"X-Spiral-Key":key.repeat(64),...extra}});
    assert.equal(response.headers.get("cache-control"),"no-store");
    return response.text();
  };
  const backup = async (key,name="newbie") =>
    JSON.parse(await api("account/backup",key,{"X-Spiral-Account":name}));
  const transfer = async (key,code) =>
    JSON.parse(await api("account/restore",key,{"X-Spiral-Recovery":code}));
  const auth = key => api("auth/es?account=10002",key);
  assert.equal((await backup("a","Shogun")).code,"account_unavailable");
  assert.equal((await backup("b")).code,"account_unavailable");
  const firstCode = (await backup("a")).recovery;
  const secondCode = (await backup("a")).recovery;
  assert.match(secondCode,/^10002-[a-f0-9]{32}$/);
  assert.equal((await transfer("b",firstCode)).code,"account_unavailable");
  assert.equal((await transfer("a",secondCode)).code,"account_unavailable");
  await stop();
  await connect(true);
  const oldToken = await auth("a");
  const results = await Promise.all([transfer("b",secondCode),transfer("b",secondCode)]);
  assert.equal(results.filter(r=>r.account==="newbie").length,1);
  assert.equal((await transfer("c",secondCode)).code,"account_unavailable");
  assert.equal(JSON.parse(await auth("a")).code,"account_unavailable");
  await assert.rejects(request("BoutOpr",guide),/Disconnected/);
  for (const logicToken of [oldToken,await auth("b")]) {
    ws=new WebSocket("ws://127.0.0.1:20019/");
    ws.binaryType="arraybuffer";
    await once(ws,"open");
    const login=request("LoginNode",{logicToken});
    if (logicToken===oldToken) await assert.rejects(login,/Disconnected/);
    else await login;
  }
  assert.equal(player.BaseInfo.Level,2);
  assert.equal(player.BaseInfo.Gold,20000);
  assert.equal((await store.load(10002)).state.profile.recoveryHash,undefined);
  const upgrade={itemOpr:1,itemKey:2001};
  await request("ItemOpr",upgrade);
  const upgraded=await store.load(10002);
  assert.equal(upgraded.state.gold,19980);
  const part=new Map(upgraded.state.topParts).get(2001);
  assert.equal(part.Level,2);
  assert.equal(part.Piece,1);
  const [display]=await request("QueryDisPlayInfo",{QueryType:6,ids:[10002]});
  assert.equal(display.ToytopPart.find(p=>p.idx===2001).Level,2);
  for (const slot of [1,2,3]) assert.equal(display.ToytopPart.filter(p=>p.PartAs===slot).length,3);
  assert.equal(new Map(upgraded.state.defaultItems).get(1413565524),10);
  await request("ItemOpr",upgrade);
  assert.deepEqual(await store.load(10002),upgraded);
  const enter={raceType:5,boutOpr:Logic.E_BoutOpr.E_RACE_CHAMPION_ENTER,RaceID:-46,param1:1,param3:1};
  const result={...enter,boutOpr:Logic.E_BoutOpr.E_RACE_CHAMPION_WIN,param2:1};
  await request("BoutOpr",result);
  assert.deepEqual(await store.load(10002),upgraded);
  await request("BoutOpr",enter);
  // A client crash between rounds must not cost another ticket on re-entry.
  const interrupted = (await store.load(10002)).state;
  assert.equal(new Map(interrupted.raceHistory).get(5).Vouchers,9);
  const closed = once(ws,"close");
  ws.close();
  await closed;
  ws = new WebSocket("ws://127.0.0.1:20019/");
  ws.binaryType = "arraybuffer";
  await once(ws,"open");
  await request("LoginNode",{logicToken:await auth("b")});
  await request("BoutOpr",enter);
  const rejoined = (await store.load(10002)).state;
  assert.deepEqual(rejoined.profile.championPending,interrupted.profile.championPending);
  assert.equal(new Map(rejoined.raceHistory).get(5).Vouchers,9);
  await request("BoutOpr",result);
  const settled=await store.load(10002);
  const champ=new Map(settled.state.raceHistory).get(5);
  assert.equal(champ.Vouchers,9);
  assert.equal(champ.Win,2);
  assert.equal(player.BaseInfo.Gold,20030);
  assert.equal(player.BaseInfo.SaveBoxList[0].val.ItemID,1228156977);
  await request("BoutOpr",result);
  assert.deepEqual(await store.load(10002),settled);
  const open={itemOpr:3,itemKey:1228156977,param1:1,param2:1};
  await request("ItemOpr",open);
  const opened=await store.load(10002);
  assert.equal(opened.state.profile.championBoxes.length,0);
  assert.equal(opened.state.level,3);
  assert.equal(opened.state.gold,40080); // 50 chest gold and 20,000 for level 3
  assert.ok(new Map(opened.state.midParts).has(2011));
  await request("ItemOpr",open);
  assert.deepEqual(await store.load(10002),opened);
  for (let slot=2;slot<=5;slot++) {
    const entry={...enter,RaceID:-45-slot,param1:slot};
    await request("BoutOpr",entry);
    await request("BoutOpr",{...entry,boutOpr:result.boutOpr,param2:1});
  }
  const query={raceType:5,boutOpr:Logic.E_BoutOpr.E_RACE_QUERY_CHAMPION};
  await request("BoutOpr",query);
  const promoted=await store.load(10002);
  const bronze=new Map(promoted.state.raceHistory).get(5);
  assert.equal(bronze.RaceScore,2);
  assert.equal(bronze.Win,0);
  assert.equal(bronze.LeagueIndex,2);
  assert.equal(promoted.state.profile.previousChampionship.mask,62);
  await request("BoutOpr",query);
  assert.deepEqual(await store.load(10002),promoted);
  const locked={itemOpr:3,itemKey:1228026420,param1:2,param2:1};
  assert.equal(promoted.state.profile.championBoxes[0].val.CanOpenTime,0);
  await request("ItemOpr",locked);
  await request("ItemOpr",{...locked,param2:0});
  assert.deepEqual(await store.load(10002),promoted);
  await request("ItemOpr",{...locked,itemOpr:4});
  const started=await store.load(10002);
  const due = started.state.profile.championBoxes[0].val.CanOpenTime;
  assert.ok(Math.abs(due-require("../server/championship").seconds()-3600)<5);
  await request("ItemOpr",{...locked,itemOpr:4});
  await request("ItemOpr",{itemOpr:4,itemKey:1228025907,param1:3});
  assert.deepEqual(await store.load(10002),started);
  const options = value => request("InformationOpr",value === undefined ?
    {OprType:90} : {OprType:91,iParam:value});
  assert.equal(await options(),100);
  assert.equal(await options(8),100);
  const before=started.state;
  const piece=s=>new Map(s.topParts).get(2001);
  for(let bits=0;bits<8;bits++){
    assert.equal(await options(bits),100+bits);
    assert.equal(player.BaseInfo.Gold,bits&1 ? 99999999 : before.gold);
    assert.equal(player.BaseInfo.Diamond,bits&1 ? 9999999 : before.diamond);
    assert.equal(player.RogueLikeItem.KeyNum,bits&2 ? 999 : before.rogueKeyNum);
    assert.equal(player.BaseInfo.Mobility,bits&2 ? 999 : before.mobility);
    assert.equal(player.BaseInfo.TopPartList.find(x=>x.idx===2001).val.Piece,
      bits&4 ? 99999 : piece(before).Piece);
  }
  const disconnected=once(ws,"close");
  ws.close();
  await disconnected;
  ws=new WebSocket("ws://127.0.0.1:20019/");
  ws.binaryType="arraybuffer";
  await once(ws,"open");
  await request("LoginNode",{logicToken:await auth("b")});
  assert.equal(await options(),107);
  assert.equal(await request("LightRank",{rankType:1,isGlobal:1}),0);
  await request("ItemOpr",upgrade);
  const after=(await store.load(10002)).state;
  assert.equal(piece(after).Level,piece(before).Level+1);
  assert.equal(piece(after).Piece,piece(before).Piece);
  assert.equal(after.gold,before.gold);
  assert.equal(after.diamond,before.diamond);
  assert.equal(after.rogueKeyNum,before.rogueKeyNum);
  assert.equal(after.mobility,before.mobility);
  assert.equal(await options(0),100);
  assert.equal(player.BaseInfo.Gold,before.gold);
  assert.equal(player.BaseInfo.TopPartList.find(x=>x.idx===2001).val.Piece,piece(before).Piece);
  const gift = {goodsID:10,costType:0,goodsNum:1};
  assert.equal(await request("ShopOpr",gift),6);
  const dailyGift=await store.load(10002);
  assert.equal(dailyGift.state.gold,after.gold+200);
  assert.equal(await request("ShopOpr",{...gift,goodsID:11}),6);
  assert.equal(await request("ShopOpr",{...gift,goodsID:12}),6);
  const claimedGift=await store.load(10002);
  assert.equal(claimedGift.state.diamond,after.diamond+70);
  assert.equal(await request("ShopOpr",gift),4);
  assert.equal(await request("ShopOpr",{...gift,goodsID:1,costType:1}),2);
  assert.deepEqual(await store.load(10002),claimedGift);
  const draw = {lotteryId:3,times:1,hasCost:0};
  assert.equal(await request("Lottery",draw),1);
  const drawn=await store.load(10002);
  assert.equal(new Map(drawn.state.costRecord).get(1227894833),2000);
  assert.equal(await request("Lottery",draw),3);
  assert.equal(await request("Lottery",{...draw,times:11}),4);
  assert.deepEqual(await store.load(10002),drawn);
  assert.equal(await options(1),101);
  assert.equal(await request("ShopOpr",gift),4);
  assert.equal(await request("ShopOpr",{...gift,goodsID:4}),6);
  assert.equal((await store.load(10002)).state.diamond,drawn.state.diamond);
  await options(0);
  const achieve = AchieveID=>request("AchievementOpr",{AchieveID});
  const earnedGold = 1093677616;
  const beforeClaim=await store.load(10002);
  assert.deepEqual(await achieve(-1),[1,false]);
  assert.deepEqual(await store.load(10002),beforeClaim);
  assert.deepEqual(await achieve(earnedGold),[0,true]);
  const paid=await store.load(10002);
  assert.equal(paid.state.diamond,beforeClaim.state.diamond+5);
  assert.equal(player.Achievement.TotalScore,5);
  assert.equal(player.Achievement.Detail.find(d=>d.idx===earnedGold).val.Level,2);
  assert.deepEqual(await achieve(earnedGold),[0,false]);
  assert.deepEqual(await store.load(10002),paid);
  const refresh = iParam=>request("InformationOpr",{OprType:22,iParam});
  assert.equal(await refresh(1),0);
  assert.deepEqual(await store.load(10002),paid);
  await options(1);
  assert.equal(await refresh(1),1);
  const rerolled=await store.load(10002);
  assert.equal(rerolled.state.diamond,paid.state.diamond);
  assert.equal(new Map(rerolled.state.shopPageRefreshTimes).get(1),1);
  assert.notDeepEqual(rerolled.state.dailyShop.items,paid.state.dailyShop.items);
  assert.deepEqual(rerolled.state.limitEvents,paid.state.limitEvents);
  assert.equal(playerInfo.DailyShop.NextUpdateTime,rerolled.state.dailyShop.nextUpdateTime+28800);
  assert.equal(await refresh(999),0);
  assert.deepEqual(await store.load(10002),rerolled);
  await options(0);
  const password = "temporary test phrase";
  const accountRequest = async (action,key,pw=password,account="Newbie") =>
    (await fetch("http://127.0.0.1:20019/account/"+action,{
      method:"POST",headers:{"X-Spiral-Key":key.repeat(64),"Content-Type":"application/json"},
      body:JSON.stringify({password:pw,account})})).json();
  const denied = "account_unavailable";
  assert.equal((await accountRequest("password","c")).code,denied);
  assert.equal((await accountRequest("password","b",password,"Shogun")).code,denied);
  assert.equal((await accountRequest("password","b")).code,"ok");
  assert.equal(JSON.stringify(await store.load(10002)).includes(password),false);
  assert.equal((await accountRequest("password","b")).code,denied);
  assert.equal((await accountRequest("signin","c",password+"!")).code,denied);
  assert.equal((await accountRequest("signin","c")).account,"newbie");
  for (const key of ["b","c"]) {
    assert.equal(JSON.parse(await api("login?account=newbie",key)).id,10002);
    assert.ok((await auth(key)).length>50);
  }
  assert.equal((await transfer("d",(await backup("c")).recovery)).account,"newbie");
  assert.equal((await accountRequest("signin","c")).code,denied);
  assert.equal(JSON.parse(await auth("b")).code,denied);
  assert.equal(JSON.parse(await auth("c")).code,denied);
  assert.equal((await store.load(10002)).state.diamond,rerolled.state.diamond);
  assert.deepEqual(await store.load(10001),owner);
});
