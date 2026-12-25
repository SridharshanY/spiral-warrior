"""Build the mobile v2 release from the verified 16 KB mobile APK."""
from pathlib import Path
import hashlib
import os
import runpy
import shutil
import struct
import subprocess
from tempfile import TemporaryDirectory
import zipfile

from check_android_pages import check

BUILDS = Path.home() / "Spiral Warrior Builds"
SOURCE = BUILDS / "Bases/spiral_warrior_16k_mobile.apk"
OWNER = os.environ.get("SW_OWNER") == "1"
OUTPUT = (Path.home() / ".spiral-warrior/owner-2.3.0-rc8.apk" if OWNER else
          BUILDS / "QA/spiral_warrior_public_2.3.0_rc8.apk")
BASE_SHA256 = "35bce0d92fedfdb5d8806fd1a88790a4564fc91b555507aebb72ab110774aa8d"
NAME = "2.3.0-owner-rc8" if OWNER else "2.3.0-rc8"
CODE = 183 if OWNER else 182
ENDPOINT = "https://spiral-warrior.onrender.com"
if os.environ.get("SW_AUDIO_QA") == "1":
    if OWNER:
        raise ValueError("Owner credentials require the production HTTPS endpoint")
    SOURCE = BUILDS / "Bases/spiral_warrior_16k_local.apk"
    OUTPUT = Path("scratch/public-local.apk")
    BASE_SHA256 = "a0642762fc968568d1d5ebe633e4e6aba01d016314e75f8631a2fedb1dab4bde"
    ENDPOINT = "http://127.0.0.1:20000"


def patch_login(js):
    # The director persists after the login scene. Remove the same callback
    # on teardown so later table loads cannot access destroyed UI nodes.
    event = "h.GameEvent.GameTableDataLoadFullCompleted"
    subscribe = f"cc.director.on({event}, this.checkShowLoginBtn.bind(this), this);"
    cleanup = "u.x3.emitter.off(h.UpdateUIEvent.RequestServerEnd, void 0, this);"
    if js.count(subscribe) != 1 or js.count(cleanup) != 1:
        raise ValueError("Login scene listener changed")
    js = js.replace(subscribe, f"cc.director.on({event}, this.checkShowLoginBtn, this);")
    js = js.replace(cleanup, f"cc.director.off({event}, this.checkShowLoginBtn, this);\n" + cleanup)
    # Keep the first two local training divisions. For higher divisions use
    # the game's ChampLoad protocol instead of the retired ranking service.
    legacy = "e.prototype.oldVersion = function(e) {\nreturn !0;\n};"
    if js.count(legacy) != 1:
        raise ValueError("Championship routing changed")
    js = js.replace(legacy, legacy.replace("!0", "!1"))
    if not OWNER and ENDPOINT.startswith("https:"):
        saved = "void 0 != e && (this.userName.string = e);"
        if js.count(saved) != 1:
            raise ValueError("Saved login field changed")
        js = js.replace(saved, "this.userName.maxLength = 48;\n" + saved + """
if (/^shogun$/i.test(this.userName.string.trim())) this.userName.string = "";""")
        anchor = "this.showLoginID();\nthis.showLoginSign();"
        if js.count(anchor) != 1:
            raise ValueError("Login controls changed")
        for old, new in [
            ("var s = Number(this.account), u = !1;", "var s = NaN, u = !1;"),
            ("r.default.GetLoginServerUrl() + this.account;", "r.default.GetLoginServerUrl() + encodeURIComponent(this.account);"),
            ("t.prototype.onBtnInputLogin = function() {", """t.prototype.onBtnInputLogin = function() {
if (!this.userName.string.trim()) return this.swEditName();"""),
            ("p.ui.loginErrorTip(u.default.TXT_LOGIN_ERROR_ACCOUNT);", """if (n.code === "account_unavailable") {
p.ui.createHintUI_Confirm("Name unavailable on this phone. Choose another username or use Restore save with your recovery code.");
} else p.ui.loginErrorTip(u.default.TXT_LOGIN_ERROR_ACCOUNT);""")
        ]:
            if js.count(old) != 1:
                raise ValueError("Login patch mismatch: " + old)
            js = js.replace(old, new)
        js = js.replace(anchor, anchor + """
var swLogin = this, swField = this.userName.node, swEditing = false;
this.swEditName = function() {
  if (swEditing) return;
  swEditing = true;
  var bridge = "com/oversea/spinarena/SaveTransfer";
  jsb.reflection.callStaticMethod(bridge,"editName","(Ljava/lang/String;)V",swLogin.userName.string || "");
  function readName() {
    var result = jsb.reflection.callStaticMethod(bridge,"takeName","()Ljava/lang/String;");
    if (!result) return;
    swLogin.unschedule(readName);
    swEditing = false;
    if (result.charAt(0) === "+") swLogin.userName.string = result.slice(1);
  }
  swLogin.schedule(readName,0.15);
};
this.userName.placeholder = "Tap to enter username";
var swTap = new cc.Node("EditUsername");
swField.addChild(swTap,100);
swTap.setContentSize(swField.width,Math.max(swField.height,76));
swTap.setPosition((0.5-swField.anchorX)*swField.width,(0.5-swField.anchorY)*swField.height);
swTap.on(cc.Node.EventType.TOUCH_START,function(event){ event.stopPropagation(); });
swTap.on(cc.Node.EventType.TOUCH_END,function(event){ event.stopPropagation(); swLogin.swEditName(); });
var swTransfer = new cc.Node("SaveTransfer");
this.loginNode.addChild(swTransfer);
var swLabel = swTransfer.addComponent(cc.Label);
swLabel.string = "Create code  /  Restore save";
swLabel.fontSize = 26;
swLabel.lineHeight = 52;
swTransfer.color = cc.color(255,230,160);
var swOutline = swTransfer.addComponent(cc.LabelOutline);
swOutline.color = cc.color(27,16,55);
swOutline.width = 3;
swTransfer.on(cc.Node.EventType.TOUCH_END, function() {
  jsb.reflection.callStaticMethod("com/oversea/spinarena/SaveTransfer","show",
    "(Ljava/lang/String;)V",this.userName.string || "");
},this);
this.scheduleOnce(function() {
  var size = cc.view.getVisibleSize(), origin = cc.view.getVisibleOrigin();
  swTransfer.setPosition(this.loginNode.convertToNodeSpaceAR(
    cc.v2(origin.x + size.width / 2, origin.y + size.height * 0.125)));
},0);""")
    key = 'jsb.reflection.callStaticMethod("com/oversea/spinarena/ShortEffects","installKey","()Ljava/lang/String;")'
    if OWNER:
        token = (Path.home() / ".spiral-warrior/owner.key").read_text().strip()
        if hashlib.sha256(token.encode()).hexdigest() != Path("server/owner.sha256").read_text().strip():
            raise ValueError("Owner credential mismatch")
        key = '"' + token + '"'
    for xhr, url, context in [("t","n","this.state = b.ConnectingLoginServer;"),
                              ("o","s","};\ne.prototype.apply_url = function")]:
        send = f"{xhr}.send();\n{context}"
        if js.count(send) != 1:
            raise ValueError("Login request mismatch")
        js = js.replace(send, f'''if ({url}.indexOf("{ENDPOINT}/") !== 0) throw Error("Login host mismatch");
{xhr}.setRequestHeader("X-Spiral-Key", {key});
{send}''')
    return js


def patch_audio(js):
    common = """function Oe(e, t) {
return o.default.isClosePlayEffect ? 0 : cc.audioEngine.playEffect(e, t);
}
t.playEffect = Oe;"""
    touch = "cc.Button.prototype._delayEnd = !0;"
    choose = "var t = this.toyTopInfoNode.indexOf(e.node), n = o.default.instance.matchMgr;"
    edits = {
        common: Path("tools/audio_effects.js").read_text(encoding="utf8"),
        touch: touch + """
var swEnd = cc.Button.prototype._onTouchEnded;
if (swEnd) cc.Button.prototype._onTouchEnded = function(event) {
  if (this._pressed && this.interactable && this.enabledInHierarchy &&
      cc.swBattleCue && !this.node.getComponent("AutoBtnAudio") &&
      !(this instanceof cc.Toggle)) cc.swBattleCue("click");
  return swEnd.apply(this,arguments);
};""",
        choose: choose + """
if (t >= 0 && this.swTopIndex !== t && cc.swBattleCue) cc.swBattleCue("selection");
this.swTopIndex = t;""",
        "var t = r.ui.playEffect(e.clip, !1);\ncc.audioEngine.setVolume(t, e.volume);":
            """if (!e.clip) { if (cc.swBattleCue) cc.swBattleCue("click"); return; }
var t = r.ui.playEffect(e.clip, !1, "click", e.volume);
if (t >= 0) cc.audioEngine.setVolume(t, e.volume);""",
        "this.isEffect && !s.default.isClosePlayEffect && this.loop && cc.audioEngine.stopEffect(this.audioId);":
            """if (this.isEffect && this.swLoopId >= 0) {
cc.audioEngine.stop(this.swLoopId);
this.swLoopId = -1;
}""",
    }
    for old,new in edits.items():
        expected = 2 if "stopEffect" in old else 1
        if js.count(old) != expected:
            raise ValueError("Audio patch mismatch: " + old)
        js = js.replace(old,new)
    for clip,loop in [("n","t"),("t","this.loop")]:
        call = f"this.audioId = o.ui.playEffect({clip}, {loop});"
        if js.count(call) != 1:
            raise ValueError(call)
        js = js.replace(call, "if (this.swLoopId >= 0) cc.audioEngine.stop(this.swLoopId);\n" +
                        call + f"\nthis.swLoopId = {loop} ? this.audioId : -1;")
    start = js.index("t.prototype.addCollisionEffect = function(e, t, n, i, a)")
    end = js.index("t.prototype.addOverFinishEffectBegin",start)
    segment = js[start:end]
    if segment.count("], !1);") != 6:
        raise ValueError("Unexpected collision bindings")
    return js[:start] + segment.replace("], !1);", '], !1, "impact");') + js[end:]


def patch_adventure(js):
    helper = Path("tools/adventure_layout.js").read_text(encoding="utf8")
    edits = {
        "0 === (o = i._hpArray[t]) && (e *= .5);\ni._hpArray[t] = Math.ceil(i._hpArray[t] + r[t] * e);":
            "var recovery = 0 === i._hpArray[t] ? e * .5 : e;\ni._hpArray[t] = Math.min(r[t], Math.ceil(i._hpArray[t] + r[t] * recovery));",
        "e.prototype.loadMap = function() {": helper + "\ne.prototype.loadMap = function() {",
        "this._map = b.createMap(n);": "this._map = b.createMap(n);\nrememberAdventure(this,n,this._map);",
        "this._map = b.createMap(e.RogueLikeMap.RandomSeed);": "this._map = resumeAdventure(this,e.RogueLikeMap);",
        "if (void 0 == o) {\nl.default.instance.JavaSvrSender.RogueLike_Giveup(this.chapterId);\nreturn !1;\n}":
            'if (void 0 == o) { console.warn("[Adventure] unknown node",n); continue; }',
    }
    if not OWNER:
        power = Path("tools/adventure_power.js").read_text(encoding="utf8")
        part = "c.setLevelPart(+l, d.Level, d.CurSkin, f, u.SyncDataManager.getID());"
        entry = "this._hpArray = this.getToyTopMaxHp();\nthis.currentGrid = this._startGrid;"
        hp = "e.prototype.getToyTopMaxHp = function() {\nvar e = this.lineup;"
        edits[part] = part.replace("d.Level", "Math.max(d.Level || 1, adventureFloor(this))")
        edits[entry] = entry.replace("getToyTopMaxHp()", "getToyTopMaxHp(!0)")
        edits[hp] = power + "\ne.prototype.getToyTopMaxHp = function(starting) {\n" + (
            "var e = starting ? adventureStartingTeam(this,l.default.instance.player.mainLineup) : this.lineup;")
    for old, new in edits.items():
        if js.count(old) != 1:
            raise ValueError("Adventure patch mismatch: " + old)
        js = js.replace(old, new)
    return js


def patch_resources(js):
    if OWNER:
        return js
    ui = Path("tools/resource_settings.js").read_text(encoding="utf8")
    edits = {
        "this.updatePlayBgm();": ui + "\nthis.updatePlayBgm();",
        "cc.director.off(u.UpdateUIEvent.PANEL_CONFIG_UPDATE, this._updateEventHandler, this);":
            'cc.director.targetOff(this);',
        "e.prototype.Info_ChangeHeadIcon = function(e, t) {": """
e.prototype.ResourceOptions = function(value) {
var req = a.CS_InformationOpr.create();
req.OprType = value == null ? 90 : 91;
if (value != null) req.iParam = value;
this.javaSvrClient.sendProtoBuf(a.ERequestTypes.ECS_InformationOpr,a.CS_InformationOpr.encode(req).finish(),req);
};
e.prototype.Info_ChangeHeadIcon = function(e, t) {""",
        "e.prototype.process_InformationOpr = function(e) {": """
e.prototype.process_InformationOpr = function(e) {
if (e.OprType === 90 || e.OprType === 91) {
if (e.ItemID >= 100 && e.ItemID <= 107) cc.director.emit("sw-resource-options",e.ItemID-100);
return;
}""",
    }
    for old, new in edits.items():
        if js.count(old) != 1:
            raise ValueError("Resource settings patch mismatch: " + old)
        js = js.replace(old, new)
    return js


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def version_manifest(data):
    xml = bytearray(data)
    kind, header, size, count, styles, flags, start, _ = struct.unpack_from("<HH6I", xml, 8)
    if (kind, header, styles, flags, start) != (1, 28, 0, 0, 28 + 4 * count):
        raise ValueError("Unexpected string pool")
    offsets = struct.unpack_from(f"<{count}I", xml, 36)
    base = 8 + start

    def string(index):
        pos = base + offsets[index]
        length, = struct.unpack_from("<H", xml, pos)
        return xml[pos + 2:pos + 2 + 2 * length].decode("utf-16le")

    pos = 8 + size
    while pos < len(xml):
        tag, _, length = struct.unpack_from("<HHI", xml, pos)
        if tag == 0x102:
            break
        if length < 8:
            raise ValueError("Invalid manifest chunk")
        pos += length
    if string(struct.unpack_from("<I", xml, pos + 20)[0]) != "manifest":
        raise ValueError("Missing manifest root")
    first, stride, attrs = struct.unpack_from("<HHH", xml, pos + 24)
    fields = {}
    for i in range(attrs):
        at = pos + 16 + first + stride * i
        fields[string(struct.unpack_from("<I", xml, at + 4)[0])] = at
    code = fields["versionCode"] + 16
    index, = struct.unpack_from("<I", xml, fields["versionName"] + 16)
    old = string(index)
    if old != "1.1.0.96" or struct.unpack_from("<I", xml, code)[0] != 153:
        raise ValueError("Unexpected base version")
    struct.pack_into("<I", xml, code, CODE)
    new = struct.pack("<H", len(NAME)) + NAME.encode("utf-16le") + bytes(2)
    old_size = 4 + len(old) * 2
    new += bytes((old_size - len(new)) % 4)
    delta = len(new) - old_size
    at = base + offsets[index]
    xml[at:at + old_size] = new
    for i, offset in enumerate(offsets):
        if offset > offsets[index]:
            struct.pack_into("<I", xml, 36 + 4 * i, offset + delta)
    struct.pack_into("<I", xml, 12, size + delta)
    struct.pack_into("<I", xml, 4, len(xml))
    return xml


def main():
    if digest(SOURCE) != BASE_SHA256:
        raise ValueError("Expected the tested mobile base APK")
    keys = [Path("scratch") / name for name in ("debug_key.xml", "debug_cert.der", "debug_pub.der")]
    if not all(key.is_file() for key in keys):
        raise FileNotFoundError("Existing Android signing files are required for updates")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=OUTPUT.parent if OWNER else "scratch", prefix="mobile-v2-") as directory:
        build(Path(directory), keys)


def effects_dex(directory):
    sdk = Path(os.environ["ANDROID_HOME"])
    android = sdk / "platforms/android-34/android.jar"
    javac = Path(os.environ["JAVA_HOME"]) / "bin/javac.exe"
    d8 = sdk / "build-tools/36.0.0/d8.bat"
    sources = ["tools/ShortEffects.java"]
    if not OWNER and ENDPOINT.startswith("https:"):
        sources.append("tools/SaveTransfer.java")
    subprocess.run([javac, "--release", "8", "-encoding", "UTF-8", "-classpath",
                    android, "-d", directory, *sources], check=True)
    subprocess.run([d8, "--min-api", "21", "--lib", android, "--output", directory,
                    *directory.rglob("*.class")], check=True)
    return (directory / "classes.dex").read_bytes()


def build(directory, keys):
    effects = effects_dex(directory)
    os.environ.update(SW_SERVER_URL=ENDPOINT, SW_RECONNECT="1")
    builder = runpy.run_path("scratch/build_apk_96.py")
    project = "assets/src/project.jsc"
    build_js = builder["patch_project_js"]
    encrypt = builder["xxtea_encrypt"]
    def with_layout(data, key):
        source = patch_login(patch_audio(patch_resources(patch_adventure(data.decode("utf8"))))).encode("utf8")
        subprocess.run(["node", "--check"], input=source, check=True)
        return encrypt(source, key)
    build_js.__globals__["xxtea_encrypt"] = with_layout
    script = build_js()
    temp = directory / "unsigned.apk"
    candidate = directory / "signed.apk"
    with zipfile.ZipFile(SOURCE) as src, zipfile.ZipFile(temp, "w") as dst:
        for entry in src.infolist():
            if entry.filename == "AndroidManifest.xml":
                dst.writestr(entry, version_manifest(src.read(entry)))
            elif entry.filename == project:
                dst.writestr(entry, script)
            else:
                # Stream untouched game assets to bound peak memory.
                with src.open(entry) as reader, dst.open(entry, "w") as writer:
                    shutil.copyfileobj(reader, writer, 1024 * 1024)
        dst.writestr("classes6.dex", effects)
    align = builder["ZIPALIGN"]
    subprocess.run([align, "-f", "-P", "16", "4", temp, candidate], check=True)
    builder["v2_sign_apk"](candidate, *keys)
    subprocess.run([align, "-c", "-P", "16", "4", candidate], check=True)
    if not check(candidate):
        raise ValueError("Native library verification failed")
    with zipfile.ZipFile(SOURCE) as src, zipfile.ZipFile(candidate) as dst:
        if src.namelist() + ["classes6.dex"] != dst.namelist() or dst.read("classes6.dex") != effects:
            raise ValueError("Archive verification failed")
        for name in src.namelist():
            if name == "AndroidManifest.xml":
                expected = version_manifest(src.read(name))
            elif name == project:
                expected = script
            else:
                with src.open(name) as left, dst.open(name) as right:
                    while True:
                        chunk = left.read(1024 * 1024)
                        if chunk != right.read(1024 * 1024):
                            raise ValueError(f"Unexpected change to {name}")
                        if not chunk:
                            break
                continue
            if expected != dst.read(name):
                raise ValueError(f"Unexpected change to {name}")
    candidate.replace(OUTPUT)
    print(OUTPUT, digest(OUTPUT))


if __name__ == "__main__":
    main()
