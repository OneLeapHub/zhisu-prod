@echo off
chcp 65001 >nul
echo 启动后端与前端（请先在当前窗口设置 MYSQL_PASSWORD 环境变量）
start "zhisu-backend" cmd /k "%~dp0start-backend.cmd"
timeout /t 3 /nobreak >nul
start "zhisu-frontend" cmd /k "%~dp0start-frontend.cmd"
echo 后端: http://localhost:8080   前端: http://localhost:5173