/* Inserted in the supplied RogueLikeMgr module. Store topology only.
 * Visited events, HP, choices and completion always come from the server. */
function adventureLayoutKey(mgr) {
  return "AdventureLayout.v2." + u.SyncDataManager.getID() + "." + mgr.chapterId + "." + mgr.chapterLevel;
}
function rememberAdventure(mgr, seed, map) {
  if (mgr.chapterId <= 0) return;
  var snapshot = {key:adventureLayoutKey(mgr), seed:seed, rows:map.values().map(function(g) {
    return [g.x,g.y,g.pathType,g.eventType,g.MainRange,
      g.eventData && g.eventData.EventID,g.nextList.map(function(child){return child.id;})];
  })};
  mgr._adventureLayout = snapshot;
  try { cc.sys.localStorage.setItem(adventureLayoutKey(mgr), JSON.stringify(snapshot)); }
  catch (err) { console.warn("[Adventure] layout storage unavailable"); }
}
function resumeAdventure(mgr, saved) {
  var seed = saved.RandomSeed, map, key = adventureLayoutKey(mgr);
  if (mgr.chapterId <= 0) return b.createMap(seed);
  try {
    var cache = mgr._adventureLayout;
    if (!cache || cache.seed !== seed || cache.key !== key) cache = JSON.parse(cc.sys.localStorage.getItem(key));
    if (cache && cache.key === key && cache.seed === seed && cache.rows.length) {
      map = new es.DictionaryNum();
      cache.rows.forEach(function(row) {
        var g = b.create(row[0],row[1],row[2]);
        g.eventType = row[3];
        g.MainRange = row[4];
        if (row[5] && !saved.Nodes[g.id]) {
          var events = c.default.instance.rogueLikeManager, data = events.getItem(row[5]);
          if (data) events.setEvent(g,data);
        }
        map.add(g.id,g);
      });
      cache.rows.forEach(function(row) {
        var g = map.at(b.createId(row[0],row[1]));
        row[6].forEach(function(id) {
          var child = map.at(id);
          child.fromList.push(g);
          g.nextList.push(child);
        });
      });
      if (!map.values().some(function(g){return g.pathType===i.Start;}) ||
          !map.values().some(function(g){return g.pathType===i.Boss;})) map = null;
    }
  } catch (err) { map = null; }
  if (!map) map = b.createMap(seed);
  // Legacy installs have no layout cache. Keep completed branches even when
  // regeneration chose another route. Link them to the nearest existing grid.
  Object.keys(saved.Nodes).forEach(function(k) {
    var id = +k;
    if (!saved.Nodes[k] || map.at(id)) return;
    var x = id % 10000, y = Math.floor(id / 10000);
    var g = b.create(x,y,i.Brench), closest, distance = Infinity;
    map.values().forEach(function(other) {
      if (other.pathType === i.Boss) return;
      var d = Math.abs(other.x-x) + Math.abs(other.y-y);
      if (d < distance) { closest = other; distance = d; }
    });
    closest.nextList.push(g);
    g.fromList.push(closest);
    map.add(id,g);
    console.log("[Adventure] restored saved branch",id);
  });
  rememberAdventure(mgr,seed,map);
  return map;
}
