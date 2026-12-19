@echo off
chcp 65001 >nul
cd /d "%~dp0"
python "%~dp0transcrever_audio.py"
if errorlevel 1 (
    echo.
    echo O programa terminou com erro. Veja a mensagem acima.
    pause
)
