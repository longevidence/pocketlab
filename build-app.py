#!/usr/bin/env python3
"""Build a standalone Pocket Lab executable for this computer's platform.

    python3 -m pip install pywebview pyinstaller
    python3 build-app.py

The result is dist/PocketLab (dist/PocketLab.exe on Windows).
"""
import os
from pathlib import Path

import PyInstaller.__main__

import lab

os.chdir(Path(__file__).resolve().parent)
data = sorted(lab.ASSETS) + [p.name for p in Path().glob("*-OFL.txt")]
PyInstaller.__main__.run([
    "--onefile", "--windowed", "--noconfirm", "--name", "PocketLab",
    *(arg for name in data for arg in ("--add-data", name + os.pathsep + ".")),
    "pocketlab_app.py",
])
