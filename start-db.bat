@echo off
echo [XAMPP MySQL] Memulai server MySQL/MariaDB...
"C:\xampp\mysql\bin\mysqladmin.exe" -u root ping >nul 2>&1
if not errorlevel 1 (
  echo [XAMPP MySQL] Server sudah berjalan.
  pause
  exit /b 0
)
start "" /B "C:\xampp\mysql\bin\mysqld.exe" --defaults-file="C:\xampp\mysql\bin\my.ini" --standalone
for /L %%i in (1,1,15) do (
  "C:\xampp\mysql\bin\mysqladmin.exe" -u root ping >nul 2>&1
  if not errorlevel 1 (
    echo [XAMPP MySQL] Server berhasil dijalankan.
    pause
    exit /b 0
  )
  timeout /t 1 /nobreak >nul
)
echo [XAMPP MySQL] Gagal memastikan server MySQL aktif. Cek XAMPP Control Panel.
pause
