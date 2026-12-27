const {test} = require("node:test");
const assert = require("node:assert/strict");
const {purchase,rollover} = require("../server/shop");
const lottery = require("../server/lottery");
const goods = require("../server/data/ShopItem.json").Items;
const item = id => goods.find(row=>row.Id===id);
const state = () => ({level:1,diamond:150,gold:1000,limitEvents:new Map(),defaultItems:new Map(),
  currency:new Map(),profile:{},shopPageRefreshTimes:new Map(),dailyShop:{items:[{val:{GoodsID:110001}}]}});

test("only listed goods can be bought, with per-unit discounts and exact balances",()=>{
  const s = state();
  const original = structuredClone(s);
  assert.equal(purchase(s,item(1),1,1,true),2);
  assert.equal(purchase(s,item(1),0,3,false),3);
  assert.equal(purchase(s,item(1),0,0,false),4);
  assert.equal(purchase(s,item(1),0,1001,true),4);
  assert.equal(purchase(s,item(38),3,1,true),1);
  assert.equal(purchase(s,item(100000),1,1,true),1);
  assert.equal(purchase(s,{...item(1),limitLevel:2},0,1,true),5);
  assert.deepEqual(s,original);
  assert.deepEqual(purchase(s,item(1),0,2,false),{cost:150});
  assert.equal(s.diamond,0);
  assert.deepEqual(purchase(s,item(1),0,1,true),{cost:100});
  assert.equal(s.diamond,0);
  assert.equal(purchase(s,item(10),0,1,true).cost,0);
  assert.equal(purchase(s,item(10),0,1,true),4);
});

test("Time Sliders and exchange tokens still cost real items under unlimited gold",()=>{
  const s=state();
  assert.equal(purchase(s,item(110001),2,1,true),3);
  s.defaultItems.set(1194340400,200);
  assert.equal(purchase(s,item(110001),2,1,true).cost,200);
  assert.equal(s.defaultItems.get(1194340400),0);
  s.currency.set(1163276593,400);
  assert.equal(purchase(s,item(13),3,2,true).cost,400);
  assert.equal(s.currency.get(1163276593),0);
});

test("calendar limits roll independently and never reset permanent offers",()=>{
  const s=state();
  const day=iso=>Date.parse(iso)/1000;
  s.profile.loginDay=day("2026-12-26")/86400;
  for (let i=1;i<=5;i++) s.limitEvents.set(i,new Map([[10,1]]));
  s.shopPageRefreshTimes.set(1,3);
  assert.equal(rollover(s,day("2026-12-26")),false);
  assert.equal(rollover(s,day("2026-12-27")),true);
  assert.equal(s.shopPageRefreshTimes.size,0);
  assert.deepEqual([...s.limitEvents.keys()],[2,3,4,5]);
  rollover(s,day("2026-12-28"));
  assert.deepEqual([...s.limitEvents.keys()],[3,4,5]);
  rollover(s,day("2027-01-01"));
  assert.deepEqual([...s.limitEvents.keys()],[5]);
});

test("starter lottery closes on a natural or guaranteed rarity-four reward",()=>{
  const pool=require("../server/data/LuckyLottery.json").Items.find(x=>x.LotteryId===2);
  const s={Allowance:0,rarityTimes:new Map()};
  const draw=()=>lottery.draw(pool,s,box=>[{ID:box===5007?4:2}],id=>id);
  for(let n=1;n<20;n++) assert.equal(draw()[0].ID,2);
  assert.equal(s.Allowance,0);
  assert.equal(draw()[0].ID,4);
  assert.equal(s.Allowance,1);
  assert.equal(s.rarityTimes.get(4),0);
  const natural={Allowance:0,rarityTimes:new Map()};
  lottery.draw(pool,natural,()=>[{ID:4}],id=>id);
  assert.equal(natural.Allowance,1);
});

const merchant = require("../server/shop");
test("merchant packet replaces old rewards in RC7's incremental slot cache",()=>{
  const {PlayerDbDataProto:{PlayerInfoProto}}=require("../server/proto");
  const cache=new Map();
  function sync(items) {
    const wire=PlayerInfoProto.encode({DailyShop:{ItemList:merchant.stockPacket(items)}}).finish();
    for(const {idx,val} of PlayerInfoProto.decode(wire).DailyShop.ItemList) {
      if (!val) { cache.delete(idx); continue; }
      const rewards=cache.get(idx) || new Map();
      for(const r of val.RewardList) rewards.set(r.idx,r.val);
      cache.set(idx,rewards);
    }
  }
  sync([{idx:1,val:merchant.toShopItemProto(item(100010))}]);
  sync([{idx:1,val:merchant.toShopItemProto(item(102049))}]);
  assert.deepEqual([...cache.get(1)],[[4003,50]]);
});
test("merchant stock unlocks slots with level and retains existing listings",()=>{
  const s=state();
  merchant.generate(s,Date.parse("2026-12-23T16:00Z")/1000);
  const {items,nextUpdateTime}=s.dailyShop;
  assert.equal(nextUpdateTime+1514764800,Date.parse("2026-12-24T00:00Z")/1000);
  assert.equal(new Set(items.map(i=>i.idx)).size,items.length);
  assert.equal(items.filter(i=>i.val.Page===1).length,3);
  assert.equal(items.filter(i=>i.val.Page===999).length,6);
  assert.ok(items.every(i=>i.val.LimitLevel<=1));
  s.level=6;
  merchant.unlock(s);
  assert.equal(s.dailyShop.items.filter(i=>i.val.Page===1).length,4);
  assert.ok(items.every(i=>s.dailyShop.items.includes(i)));
});

test("refresh is atomic, charges 200 only for changed stock and preserves limits",()=>{
  const s=state();
  merchant.generate(s);
  const initial=structuredClone(s);
  assert.equal(merchant.refresh(s,1,false),false);
  assert.deepEqual(s,initial);
  s.diamond=200;
  for (const page of [0,2,3,6,999,101]) assert.equal(merchant.refresh(s,page,false),false);
  assert.equal(s.diamond,200);
  const old=s.dailyShop.items.find(i=>i.val.Page===1);
  s.limitEvents.set(1,new Map([[old.val.GoodsID,1],[10,1]]));
  assert.equal(merchant.refresh(s,1,false),true);
  assert.equal(s.diamond,0);
  assert.equal(s.shopPageRefreshTimes.get(1),1);
  assert.equal(s.dailyShop.nextUpdateTime,initial.dailyShop.nextUpdateTime);
  assert.equal(purchase(s,item(old.val.GoodsID),1,1,true),1);
  assert.equal(purchase(s,item(10),0,1,true),4);
  assert.deepEqual(s.dailyShop.items.filter(i=>i.val.Page===4),
    initial.dailyShop.items.filter(i=>i.val.Page===4));
  assert.equal(merchant.refresh(s,1,true),true);
  assert.equal(s.diamond,0);
  assert.equal(s.shopPageRefreshTimes.get(1),2);
  assert.ok(!s.dailyShop.items.some(i=>i.val.GoodsID===old.val.GoodsID));
});

test("discounted Store chests roll every part group at Bronze I",()=>{
  const {selectCompetitionItems}=require("../server/server");
  for(const [id,price,groups] of [
    [1,50,[[22],[22],[8],[8],[1]]],
    [2,150,[[69],[69],[26],[26],[6],[65,1]]],
    [3,500,[[325,1],[62],[62],[10],[10],[1]]]
  ]){
    const player=state();
    player.diamond=price;
    assert.deepEqual(purchase(player,item(id),0,1,false),{cost:price});
    const drops=selectCompetitionItems(item(id).ItemList[0].ID,1);
    assert.equal(drops.length,groups.length);
    drops.forEach(({Num},i)=>assert.ok(groups[i].includes(Num)));
  }
});

test("nested packs repeat whole chests and fixed stacks retain their amounts",()=>{
  const {selectCompetitionItems:roll}=require("../server/server");
  const triple=roll(1228222516);
  assert.equal(triple.length,18);
  for(let i=0;i<18;i+=6)
    assert.deepEqual(triple.slice(i,i+5).map(x=>x.Num),[69,69,26,26,6]);
  assert.deepEqual(roll(1228222518).slice(12,14),[{ID:1227894833,Num:100000},{ID:1227894834,Num:500}]);
  assert.equal(roll(1228222517)[0].Num,50000);
  for(const [id,num] of [[5001,50],[5002,25],[5003,12],[5004,2],[5005,1],[5006,25],[5007,2]])
    assert.deepEqual(roll(id).map(x=>x.Num),[num]);
});

test("reward tables resolve every group into usable stacks across league tiers",()=>{
  const {selectCompetitionItems:roll}=require("../server/server");
  const items=new Map(require("../server/data/Item.json").Items.map(i=>[i.ItemId,i]));
  const groups=new Map();
  for(const row of require("../server/data/Chance.json").Items){
    if(!groups.has(row.BoxID)) groups.set(row.BoxID,new Set());
    groups.get(row.BoxID).add(row.RandomIndex);
  }
  for(const [id,indices] of groups){
    for(const level of [1,6,11,16,21,26,31]){
      const drops=roll(id,level);
      if(id===1179406916) assert.equal(drops.length,1);
      else assert.ok(drops.length>=indices.size, "missing group in "+id+" at "+level);
      for(const drop of drops){
        assert.ok(Number.isSafeInteger(drop.Num) && drop.Num>0);
        assert.ok(items.has(drop.ID));
        assert.ok(![5,15].includes(items.get(drop.ID).itemType));
      }
    }
  }
  const wrappers=require("../server/data/Chance.json").Items.filter(r=>r.BoxID===1228288052);
  const possible=wrappers.map(r=>items.get(r.reward.ID).WrapperItem);
  const [part]=roll(1228288052);
  assert.ok(possible.some(w=>w.ID===part.ID && w.Num===part.Num));
});
