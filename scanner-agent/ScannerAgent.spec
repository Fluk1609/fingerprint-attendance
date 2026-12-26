from pathlib import Path
import sysconfig
from PyInstaller.utils.hooks import collect_all

ROOT = Path(SPECPATH)
SITE_PACKAGES = Path(sysconfig.get_paths()["purelib"])

# Collect scanner SDK wrapper and Python.NET runtime dependencies.
zkfp_datas, zkfp_binaries, zkfp_hiddenimports = collect_all("pyzkfp")
pythonnet_datas, pythonnet_binaries, pythonnet_hiddenimports = collect_all("pythonnet")
clr_datas, clr_binaries, clr_hiddenimports = collect_all("clr_loader")

# Flask-Cors is imported by agent.py and must be bundled explicitly.
cors_datas, cors_binaries, cors_hiddenimports = collect_all("flask_cors")

# Requests is used for communication with the backend.
requests_datas, requests_binaries, requests_hiddenimports = collect_all("requests")

# Include all collected data and binaries.
datas = (
    zkfp_datas + pythonnet_datas + clr_datas
    + cors_datas + requests_datas
)
binaries = (
    zkfp_binaries + pythonnet_binaries + clr_binaries
    + cors_binaries + requests_binaries
)

# Ensure ZKTeco SDK DLL is available.
zkfp_dll = SITE_PACKAGES / "pyzkfp" / "dll" / "libzkfpcsharp.dll"
if not zkfp_dll.exists():
    raise FileNotFoundError(f"ZKTeco DLL not found: {zkfp_dll}")
binaries.append((str(zkfp_dll), "pyzkfp/dll"))

# Ensure Python.Runtime.dll is bundled as a binary.
pythonnet_dll = SITE_PACKAGES / "pythonnet" / "runtime" / "Python.Runtime.dll"
if not pythonnet_dll.exists():
    raise FileNotFoundError(f"Python.Runtime.dll not found: {pythonnet_dll}")

datas = [item for item in datas if Path(item[0]).name != "Python.Runtime.dll"]
binaries = [item for item in binaries if Path(item[0]).name != "Python.Runtime.dll"]
binaries.append((str(pythonnet_dll), "pythonnet/runtime"))

hiddenimports = list(set(
    zkfp_hiddenimports + pythonnet_hiddenimports + clr_hiddenimports
    + cors_hiddenimports + requests_hiddenimports
    + [
        "clr", "pythonnet", "clr_loader",
        "PIL", "PIL.Image",
        "flask_cors", "flask_cors.extension",
        "requests", "urllib3", "charset_normalizer",
    ]
))

a = Analysis(
    ["agent.py"],
    pathex=[str(ROOT)],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)

pyz = PYZ(a.pure)
# ONEFILE: bundle Python modules, DLLs, and data files into one executable.
# PyInstaller extracts the bundled dependencies to a temporary folder at runtime.
exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    exclude_binaries=False,
    name="ScannerAgent",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    icon=str(ROOT / "fingerprint.ico"),
)
