"""Check uncompressed APK library offsets and ARM64 ELF load segments."""
from pathlib import Path
from struct import unpack_from
import sys
import zipfile

PAGE = 16384


def check(path):
    arm64 = 0
    issues = []
    with path.open("rb") as raw, zipfile.ZipFile(path) as archive:
        for info in archive.infolist():
            name = info.filename
            if not name.startswith("lib/") or not name.endswith(".so"):
                continue
            raw.seek(info.header_offset)
            header = raw.read(30)
            offset = info.header_offset + 30 + sum(unpack_from("<HH", header, 26))
            if info.compress_type == zipfile.ZIP_STORED and offset % PAGE:
                raise ValueError(f"{name} at {offset} lacks 16 KB ZIP alignment")
            if not name.startswith("lib/arm64-v8a/"):
                continue
            data = archive.read(info)
            if data[:6] != b"\x7fELF\x02\x01" or unpack_from("<H", data, 18)[0] != 183:
                raise ValueError(f"Expected ARM64 ELF in {name}")
            phoff, = unpack_from("<Q", data, 32)
            size, count = unpack_from("<HH", data, 54)
            loads = 0
            for i in range(count):
                kind, _, file_pos, address, _, _, mem_size, align = unpack_from(
                    "<IIQQQQQQ", data, phoff + size * i)
                if kind == 0x6474E552 and (address + mem_size) % PAGE:
                    issues.append(f"{name}: GNU RELRO ends at {address + mem_size:#x}")
                if kind == 1:
                    loads += 1
                    if align < PAGE or (address - file_pos) % PAGE:
                        raise ValueError(f"{name} segment {i} lacks 16 KB alignment")
            if not loads:
                raise ValueError(f"No load segments in {name}")
            arm64 += 1
    if not arm64:
        raise ValueError("No ARM64 libraries found")
    print(f"{path}: ZIP offsets and {arm64} ARM64 LOAD layouts aligned")
    if issues:
        print("Native 16 KB support incomplete. Rebuild these libraries:")
        print("\n".join(issues))
    return not issues


if __name__ == "__main__":
    if not sys.argv[1:]:
        raise SystemExit("Usage: python tools/check_android_pages.py APK [APK ...]")
    checks = [check(Path(arg)) for arg in sys.argv[1:]]
    sys.exit(0 if all(checks) else 1)
