"""Package the prototype without dependencies, local secrets, or transient Git data."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT.parent / "travel-director-prototype.zip"
EXCLUDED_DIRECTORIES = {"node_modules", ".git"}
EXCLUDED_SUFFIXES = {".tsbuildinfo", ".log"}

files = [
    path
    for path in ROOT.rglob("*")
    if path.is_file()
    and not EXCLUDED_DIRECTORIES.intersection(path.parts)
    and path.suffix not in EXCLUDED_SUFFIXES
    and path.name != ".env"
]

with ZipFile(OUTPUT, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(files):
        archive.write(path, path.relative_to(ROOT.parent))

print(f"Created: {OUTPUT}")
print(f"Files: {len(files)}")
print(f"Size: {OUTPUT.stat().st_size / 1024 / 1024:.2f} MiB")
