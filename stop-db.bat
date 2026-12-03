@echo off
echo [XAMPP MySQL] Menghentikan server MySQL/MariaDB...
"C:\xampp\mysql\bin\mysqladmin.exe" -u root shutdown
echo [XAMPP MySQL] Server berhasil dihentikan.
pause
