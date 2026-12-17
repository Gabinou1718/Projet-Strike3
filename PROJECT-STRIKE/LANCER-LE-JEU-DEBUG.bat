@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe. Installez la version LTS depuis https://nodejs.org puis relancez ce fichier.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installation des dependances (premiere fois uniquement)...
  call npm install
  if errorlevel 1 (
    echo L'installation a echoue. Verifiez la connexion / les regles du reseau.
    pause
    exit /b 1
  )
)
rem Mode developpeur : active les debug (touche H en jeu). Ne pas utiliser sur un serveur public.
set ALLOW_DEBUG=1
start "" http://localhost:3000
node server/server.js
pause
