@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Cityform
pushd "%~dp0" || exit /b 1

if not defined BLENDER_PATH set "BLENDER_PATH=%ProgramFiles%\Blender Foundation\Blender 4.5\blender.exe"
if not exist "%BLENDER_PATH%" goto blender_error

set "PYTHON_CMD=py -3"
py -3 -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>&1
if "%errorlevel%"=="0" goto check_blender
set "PYTHON_CMD=python"
python -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>&1
if "%errorlevel%"=="0" goto check_blender
echo Install Python 3.9 or newer with the Python launcher or add Python to PATH.
goto failed

:check_blender
%PYTHON_CMD% -c "import os, subprocess, sys; v = subprocess.check_output([os.environ['BLENDER_PATH'], '--version']); sys.exit(not v.startswith(b'Blender 4.5.'))"
if not "%errorlevel%"=="0" goto blender_error
echo Starting Cityform at http://127.0.0.1:8742/
echo Keep this window open while using Cityform. Press Ctrl+C to stop.
%PYTHON_CMD% server.py --open
if not "%errorlevel%"=="0" goto failed
popd
exit /b 0

:blender_error
echo Cityform requires Blender 4.5 LTS. Checked "%BLENDER_PATH%"
echo Install Blender 4.5 or set BLENDER_PATH to the full path of its blender.exe.
:failed
popd
pause
exit /b 1
