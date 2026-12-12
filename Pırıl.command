#!/bin/zsh
# Pırıl'ı çift tıkla aç: gerekirse paketleri kurar, örnek veriyi yükler, derler ve tarayıcıyı açar.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then echo "Node.js bulunamadı. https://nodejs.org adresinden 24 ya da üstünü kur."; read; exit 1; fi
[ -f .env ] || cp .env.example .env
[ -d node_modules ] || npm install || { echo "Paketler kurulamadı."; read; exit 1; }
[ -f veri/piril.db ] || npm run demo
npm run build || { echo "Derleme başarısız."; read; exit 1; }
(sleep 2; open "http://127.0.0.1:8782") &
echo "Pırıl çalışıyor: http://127.0.0.1:8782  (kapatmak için bu pencereyi kapat)"
npm start
