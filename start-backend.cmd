@echo off
chcp 65001 >nul
cd /d "%~dp0backend"
if exist "%~dp0.env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%a in ("%~dp0.env") do (
    if not "%%a"=="" if not "%%b"=="" set "%%a=%%b"
  )
)
if "%MYSQL_USERNAME%"=="" set MYSQL_USERNAME=root
if "%MYSQL_DATABASE%"=="" set MYSQL_DATABASE=zhisu_prod
if "%MYSQL_HOST%"=="" set MYSQL_HOST=localhost
if "%MYSQL_PORT%"=="" set MYSQL_PORT=3306
if "%MYSQL_PASSWORD%"=="" (
  echo [提示] 当前未设置 MYSQL_PASSWORD 环境变量。
  echo        如本机 MySQL 有密码，请先执行：set MYSQL_PASSWORD=你的密码
  echo        然后按回车继续；或 Ctrl+C 退出后重新设置。
  pause
)
call mvnw.cmd spring-boot:run