// Use the same PvE part scaling as the chapter opponents, on temporary tops only.
function adventureFloor(mgr) {
  if (!(mgr.chapterId >= 1 && mgr.chapterId <= 10)) return 1;
  var row = c.default.instance.rogueLikeChapterManager.getItem(mgr.chapterId,mgr.chapterLevel);
  if (!row || !(row.FinalBossToyTop > 0)) return 1;
  // Allow for damage carried into the boss battle from earlier encounters.
  return row.FinalBossToyTop + 1;
}

// A new run has no saved lineup yet. Compute its starting HP with the same
// part levels used by the map and battle. Never change the player's lineup.
function adventureStartingTeam(mgr, main) {
  var floor = adventureFloor(mgr);
  if (floor <= 1) return main;
  return {toyTopInfoArray:main.toyTopInfoArray.map(function(top) {
    var copy = new p.default();
    [top.top,top.middle,top.bottom].forEach(function(part) {
      var data = part.data;
      copy.setLevelPart(data.id,Math.max(data.level || 1,floor),data.skinIdx,
        data.kernArray || [],u.SyncDataManager.getID());
    });
    return copy;
  })};
}
