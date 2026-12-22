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
