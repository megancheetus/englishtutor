@echo off
title English Tutor Bot
cd /d "%~dp0"
echo Iniciando o English Tutor... (feche esta janela para desligar o bot)
echo.
call npm start
echo.
echo O bot parou. Se apareceu algum erro acima, copie a mensagem para pedir ajuda.
pause
