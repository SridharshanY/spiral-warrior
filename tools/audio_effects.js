// Use the existing game FX setting and keep music/voices outside the eviction queue.
var swEffects = [], swRecent = {}, swReady = false, swLastCue = 0;
function Oe(clip, loop, kind, volume) {
  if (!clip || o.default.isClosePlayEffect) return -1;
  var audio = cc.audioEngine, now = Date.now(), name = clip.name || clip.nativeUrl;
  if (!swReady) {
    swReady = true;
    if (audio.getMaxAudioInstance && audio.setMaxAudioInstance && audio.getMaxAudioInstance() < 32)
      audio.setMaxAudioInstance(32);
  }
  if (!loop && name && now - swRecent[name] < 45) return -1;
  var path = clip.nativeUrl || "";
  var start = path.indexOf("res/raw-assets/");
  if (!loop && start >= 0 && (kind || (clip.duration > 0 && clip.duration <= 1.5)) &&
      typeof jsb !== "undefined" && jsb.reflection) {
    try {
      var stream = jsb.reflection.callStaticMethod("com/oversea/spinarena/ShortEffects",
        "play", "(Ljava/lang/String;I)I", path.slice(start),
        typeof volume === "number" ? Math.round(volume * 100) : 100);
      if (stream > 0 || stream === -1) {
        swRecent[name] = now;
        if (kind) console.log("[SFX] Android",kind,name,stream);
        return -1; // SoundPool streams are not Cocos audio IDs.
      }
    } catch (err) { console.warn("[SFX] Android unavailable",err); }
  }
  swEffects = swEffects.filter(function(id) {
    if (!audio.getState) return true;
    var state = audio.getState(id);
    return state !== -1 && state !== 3;
  });
  if (swEffects.length >= 12) audio.stop(swEffects.shift());
  var id = audio.play(clip, !!loop, 1);
  if (id < 0 && swEffects.length) {
    audio.stop(swEffects.shift());
    id = audio.play(clip, !!loop, 1);
  }
  if (id >= 0 && !loop) {
    swEffects.push(id);
    swRecent[name] = now;
  }
  if (kind || id < 0) console.log("[SFX]",kind || "rejected",name,id);
  return id;
}
var swClips = {}, swLoading = {};
function swCue(kind) {
  if (o.default.isClosePlayEffect) return;
  var now = Date.now();
  if (kind === "click" && now - swLastCue < 85) return;
  swLastCue = now;
  if (swClips[kind]) return Oe(swClips[kind],false,kind);
  if (swLoading[kind]) return;
  swLoading[kind] = true;
  var uuid = kind === "click" ? "eaf2192b-d115-4760-b055-be6d23b6598f" : "232d4573-e785-4c91-9fb0-0e493434a2cc";
  cc.loader.load({type:"uuid",uuid:uuid},function(err,clip) {
    swLoading[kind] = false;
    if (err || !clip) return console.warn("[SFX] load failed",kind);
    swClips[kind] = clip;
    if (Date.now() - now < 500) Oe(clip,false,kind);
  });
}
cc.swBattleCue = swCue;
t.playEffect = Oe;
