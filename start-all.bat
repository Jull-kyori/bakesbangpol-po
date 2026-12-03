@echo off
title Website Bakesbangpol Ponorogo
echo ===================================================
echo   Memulai Bakesbangpol Ponorogo (XAMPP MySQL)
echo ===================================================
echo.
echo [1/3] Menyalakan Database MySQL XAMPP...
"C:\xampp\mysql\bin\mysqladmin.exe" -u root ping >nul 2>&1
if errorlevel 1 (
  start "" /B "C:\xampp\mysql\bin\mysqld.exe" --defaults-file="C:\xampp\mysql\bin\my.ini" --standalone
  for /L %%i in (1,1,15) do (
    "C:\xampp\mysql\bin\mysqladmin.exe" -u root ping >nul 2>&1
    if not errorlevel 1 goto db_ready
    timeout /t 1 /nobreak >nul
  )
)
:db_ready
echo   - MySQL XAMPP aktif di port 3306.
echo.
echo [2/3] Membuka browser (http://localhost:3000)...
start "" http://localhost:3000
echo.
echo [3/3] Menjalankan Web Server Express.js...
echo   - Situs Publik : http://localhost:3000
echo   - Panel Admin  : http://localhost:3000/admin/
echo.
echo Tekan Ctrl+C untuk menghentikan server.
echo ===================================================
echo.
npm start
