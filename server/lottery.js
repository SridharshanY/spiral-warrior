"use strict";

// Track consecutive misses by rarity. A natural hit fulfils the guarantee too.
function draw(pool, state, open, rarity) {
  const rules = pool.Allowances || [];
  let due;
  for (const rule of rules) {
    const count = (state.rarityTimes.get(rule.rarity) || 0)+1;
    state.rarityTimes.set(rule.rarity,count);
    if (count >= rule.max && (!due || rule.rarity > due.rarity)) due = rule;
  }
  const leaves = open(due ? due.BoxId : pool.PoolBoxId);
  const hit = rules.filter(rule=>leaves.some(item=>rarity(item.ID) === rule.rarity));
  for (const rule of hit) state.rarityTimes.set(rule.rarity,0);
  if (hit.length && pool.MaxAllowanceNum)
    state.Allowance = Math.min(pool.MaxAllowanceNum,state.Allowance+1);
  return leaves;
}

module.exports = {draw};
