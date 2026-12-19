"""Align the two supplied ARM64 libraries for Android 16 KB page sizes."""
from pathlib import Path
import hashlib
import runpy
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile


def align_library(original):
    # Only the two inspected ELF layouts are supported. They use PC-relative
    # code, RELA relocations and a 64 KB distance between load biases.
    if hashlib.sha256(original).hexdigest() not in {
        "04d50166dcd2eb6cdbeb9dafc280af37341825b50063915d692512f8b990ae0a",
        "24148ca4870316fed2398d3d728b9e121c4cc2d87c56a9cb3f6d3eacd8b03678",
    }:
        raise ValueError("Unrecognized ARM64 library")
    entry, ph, sh = struct.unpack_from("<QQQ", original, 24)
    stride, count, section_size, sections, names_index = struct.unpack_from("<5H", original, 54)
    # Both RELRO ends are 0x1000 mod 0x4000. Insert three 4 KB pages
    # after the program headers, shifting all sections by the same amount.
    # This keeps relative instruction offsets and the full RELRO range intact.
    delta = 0x3000
    cut = ph + stride * count
    out = bytearray(original[:cut] + bytes(delta) + original[cut:])
    struct.pack_into("<QQQ", out, 24, entry + delta, ph, sh + delta)
    for i in range(count):
        pos = ph + stride * i
        kind, flags, off, va, pa, filesz, memsz, alignment = struct.unpack_from("<II6Q", original, pos)
        if kind == 1 and off == 0:
            struct.pack_into("<QQ", out, pos + 32, filesz + delta, memsz + delta)
        elif off:
            struct.pack_into("<QQQ", out, pos + 8, off + delta, va + delta, pa + delta)
        if kind == 0x6474E552 and (va + memsz + delta) % 16384:
            raise ValueError("RELRO layout mismatch")

    names, = struct.unpack_from("<Q", original, sh + section_size * names_index + 24)
    for i in range(1, sections):
        pos = sh + section_size * i
        name, kind, flags, va, off, size = struct.unpack_from("<II4Q", original, pos)
        label = original[names + name:original.index(b"\0", names + name)]
        struct.pack_into("<QQ", out, pos + delta + 16, va + delta if va else 0, off + delta)
        if kind == 6:  # dynamic table: pointers only, never sizes or string indices
            for j in range(off, off + size, 16):
                tag, value = struct.unpack_from("<QQ", original, j)
                if tag in {3, 4, 5, 6, 7, 23, 25, 26, 0x6ffffff0, 0x6ffffffe}:
                    struct.pack_into("<Q", out, j + delta + 8, value + delta)
        elif kind == 11:  # dynamic symbols defined in this library
            for j in range(off, off + size, 24):
                index, value = struct.unpack_from("<HQ", original, j + 6)
                if 0 < index < sections:
                    struct.pack_into("<Q", out, j + delta + 8, value + delta)
        elif kind == 4:  # RELA: only RELATIVE has an image-relative addend
            for j in range(off, off + size, 24):
                target, info, addend = struct.unpack_from("<QQq", original, j)
                if (info & 0xffffffff) == 1027:
                    addend += delta
                struct.pack_into("<QQq", out, j + delta, target + delta, info, addend)
        if flags & 4 or label in {b".data.rel.ro", b".got"}:
            if out[off + delta:off + delta + size] != original[off:off + size]:
                raise ValueError(f"Unexpected change in {label}")
    return bytes(out)


def package(source, output):
    with TemporaryDirectory(dir="scratch", prefix="compat-") as directory:
        build(source, Path(directory), Path(output))


def build(source, directory, output):
    builder = runpy.run_path("scratch/build_apk_96.py")
    temp = directory / "unaligned.apk"
    candidate = directory / "signed.apk"
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(temp, "w") as dst:
        for entry in src.infolist():
            content = src.read(entry)
            if entry.filename.startswith("lib/arm64-v8a/") and entry.filename.endswith(".so"):
                content = align_library(content)
            dst.writestr(entry, content)
    align = builder["ZIPALIGN"]
    subprocess.run([align, "-f", "-P", "16", "4", temp, candidate], check=True)
    builder["v2_sign_apk"](candidate, *builder["ensure_cert"]())
    subprocess.run([align, "-c", "-P", "16", "4", candidate], check=True)
    candidate.replace(output)


if __name__ == "__main__":
    package(*sys.argv[1:])
