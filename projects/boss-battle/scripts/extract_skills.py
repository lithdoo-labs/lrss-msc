"""Archive readers used by the Boss Battle map, monster and research tools."""
import sys
from pathlib import Path

PRODUCT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PRODUCT.parent / "shared/avatar-presets"))
if __name__ == "__main__":
    import runpy
    runpy.run_module("extract_presets", run_name="__main__")
else:
    from extract_presets import WZ, cms, digest, fixed_source, load, properties, require
