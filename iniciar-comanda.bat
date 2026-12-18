@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo Preparando entorno de la comanda...
  py -m venv .venv
)

echo Instalando dependencias...
".venv\Scripts\python.exe" -m pip install -r requirements.txt

echo.
echo ==========================================
echo  COMANDA DEL BAR
echo ==========================================
echo.
echo Esta computadora queda funcionando como servidor.
echo Abrir en esta PC: http://localhost:8000
echo Abrir en telefonos/tablets del mismo WiFi: http://IP-DE-ESTA-PC:8000
echo.
echo Para cerrar la app, cerrar esta ventana o presionar Ctrl+C.
echo.

".venv\Scripts\python.exe" app.py
