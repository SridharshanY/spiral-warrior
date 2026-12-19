"""Build the mobile v2 release candidate from the verified 16 KB mobile APK."""
from pathlib import Path
import hashlib
import os
import runpy
import struct
import subprocess
from tempfile import TemporaryDirectory
import zipfile

from check_android_pages import check

SOURCE = Path("spiral_warrior_16k_mobile.apk")
OUTPUT = Path("spiral_warrior_mobile_v2_rc2.apk")
BASE_SHA256 = "35bce0d92fedfdb5d8806fd1a88790a4564fc91b555507aebb72ab110774aa8d"
NAME = "2.0.0-rc2"
CODE = 155


def patch_adventure(js):
    helper = Path("tools/adventure_layout.js").read_text(encoding="utf8")
    edits = {
        "e.prototype.loadMap = function() {": helper + "\ne.prototype.loadMap = function() {",
        "this._map = b.createMap(n);": "this._map = b.createMap(n);\nrememberAdventure(this,n,this._map);",
        "this._map = b.createMap(e.RogueLikeMap.RandomSeed);": "this._map = resumeAdventure(this,e.RogueLikeMap);",
        "if (void 0 == o) {\nl.default.instance.JavaSvrSender.RogueLike_Giveup(this.chapterId);\nreturn !1;\n}":
            'if (void 0 == o) { console.warn("[Adventure] unknown node",n); continue; }',
    }
    for old, new in edits.items():
        if js.count(old) != 1:
            raise ValueError("Adventure patch mismatch: " + old)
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
    with TemporaryDirectory(dir="scratch", prefix="mobile-v2-") as directory:
        build(Path(directory), keys)


def build(directory, keys):
    os.environ.update(SW_SERVER_URL="https://spiral-warrior.onrender.com", SW_RECONNECT="1")
    builder = runpy.run_path("scratch/build_apk_96.py")
    project = "assets/src/project.jsc"
    build_js = builder["patch_project_js"]
    encrypt = builder["xxtea_encrypt"]
    def with_layout(data, key):
        source = patch_adventure(data.decode("utf8")).encode("utf8")
        subprocess.run(["node", "--check"], input=source, check=True)
        return encrypt(source, key)
    build_js.__globals__["xxtea_encrypt"] = with_layout
    script = build_js()
    temp = directory / "unsigned.apk"
    candidate = directory / "signed.apk"
    with zipfile.ZipFile(SOURCE) as src, zipfile.ZipFile(temp, "w") as dst:
        for entry in src.infolist():
            payload = src.read(entry)
            if entry.filename == "AndroidManifest.xml":
                payload = version_manifest(payload)
            elif entry.filename == project:
                payload = script
            dst.writestr(entry, payload)
    align = builder["ZIPALIGN"]
    subprocess.run([align, "-f", "-P", "16", "4", temp, candidate], check=True)
    builder["v2_sign_apk"](candidate, *keys)
    subprocess.run([align, "-c", "-P", "16", "4", candidate], check=True)
    if not check(candidate):
        raise ValueError("Native library verification failed")
    with zipfile.ZipFile(SOURCE) as src, zipfile.ZipFile(candidate) as dst:
        if src.namelist() != dst.namelist():
            raise ValueError("Archive verification failed")
        for name in src.namelist():
            expected = src.read(name)
            if name == "AndroidManifest.xml":
                expected = version_manifest(expected)
            elif name == project:
                expected = script
            if expected != dst.read(name):
                raise ValueError(f"Unexpected change to {name}")
    candidate.replace(OUTPUT)
    print(OUTPUT, digest(OUTPUT))


if __name__ == "__main__":
    main()
