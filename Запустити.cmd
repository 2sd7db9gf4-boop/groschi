@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  Запускаю додаток "Гроші"...
echo  На комп'ютері відкрийте:  http://localhost:5173
echo  На iPhone (та сама Wi-Fi мережа) відкрийте адресу з рядка "Network" нижче.
echo  Щоб зупинити — закрийте це вікно.
echo.
call npm run dev
pause
