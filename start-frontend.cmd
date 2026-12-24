@echo off
chcp 65001 >nul
cd /d "%~dp0frontend"
if not exist "node_modules" (
  echo [zhisu] 首次运行，正在安装前端依赖...
  call npm install
  if errorlevel 1 exit /b 1
)
echo [zhisu] 前端开发服务器启动中：http://localhost:5173
echo [zhisu] 请先确保后端已在 http://localhost:8080 运行
call npm run dev