const {test} = require("node:test");
const assert = require("node:assert/strict");
const resources = require("../server/resources");
const {OWNER_ID} = require("../server/progression");

test("resource projections leave earned rewards and owned parts intact", () => {
  const s = {id:OWNER_ID+1, profile:{}, gold:20, diamond:1, mobility:30, rogueKeyNum:2,
    currency:new Map([[1227894833,20],[1227894834,1],[5000,3]])};
  const parts = new Map([[2001,{Level:1,Piece:2}]]);
  assert.equal(resources.flags(s),0);
  for (const input of [-1,8,1.5,"7",null]) assert.equal(resources.setFlags(s,input),false);
  assert.ok(resources.setFlags(s,7));
  const view = resources.display(s);
  assert.deepEqual(view.currency.map(x=>x.val),[view.gold,view.diamond,3]);
  assert.deepEqual(view.parts(parts),[{idx:2001,val:{Level:1,Piece:99999}}]);
  assert.equal(parts.get(2001).Piece,2);
  s.gold += 50;
  s.currency.set(1227894833,s.gold);
  parts.get(2001).Piece++;
  assert.ok(resources.setFlags(s,0));
  const normal = resources.display(s);
  assert.equal(normal.gold,70);
  assert.equal(normal.parts(parts)[0].val.Piece,3);
  assert.equal(normal.mobility,30);
  assert.equal(normal.keys,2);
  assert.equal(resources.setFlags({id:OWNER_ID,profile:{}},0),false);
});
