#!/usr/bin/env bash
# PDBIS relay diegimas Ubuntu 24.04 serveryje (DigitalOcean). Paleisti kaip root (Droplet Console):
#   curl -fsSL https://raw.githubusercontent.com/mindaugasbukauskas1996-ship-it/defektai/main/pdbis-relay/install.sh | bash -s -- pdbis.pavyzdys.lt
# Argumentas – domenas (A įrašas jau turi rodyti į šio serverio IP), kad Caddy gautų HTTPS sertifikatą.
set -euo pipefail

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then echo "Nurodykite domeną: bash install.sh pdbis.pavyzdys.lt"; exit 1; fi
RAW="https://raw.githubusercontent.com/mindaugasbukauskas1996-ship-it/defektai/main/pdbis-relay/server.js"

echo "== Paketai =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ufw curl ca-certificates nodejs caddy openssl

echo "== Ugniasienė =="
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo "== Programa =="
mkdir -p /opt/pdbis-relay
curl -fsSL "$RAW" -o /opt/pdbis-relay/server.js
echo '{"type":"module"}' > /opt/pdbis-relay/package.json      # server.js naudoja ES modulius
node --check /opt/pdbis-relay/server.js

ENVF=/etc/pdbis-relay.env
if [ ! -f "$ENVF" ]; then
  SECRET="$(openssl rand -hex 24)"
  cat > "$ENVF" <<EOF
RELAY_SECRET=$SECRET
PDBIS_BASE=https://pdb.eptptest.lt/api
PDBIS_API_NAME=
PDBIS_API_KEY=
EOF
  chmod 600 "$ENVF"
  NEWSECRET="$SECRET"
else
  NEWSECRET=""
fi

cat > /etc/systemd/system/pdbis-relay.service <<'EOF'
[Unit]
Description=PDBIS relay
After=network.target
[Service]
EnvironmentFile=/etc/pdbis-relay.env
ExecStart=/usr/bin/node /opt/pdbis-relay/server.js
Restart=always
User=nobody
NoNewPrivileges=true
ProtectSystem=full
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable pdbis-relay >/dev/null
systemctl restart pdbis-relay

echo "== HTTPS (Caddy) =="
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
  reverse_proxy 127.0.0.1:8080
}
EOF
systemctl enable caddy >/dev/null
systemctl restart caddy

sleep 3
echo
echo "================ REZULTATAS ================"
echo "Relay būsena:        $(systemctl is-active pdbis-relay)"
echo "Vidinė patikra:      $(curl -s http://127.0.0.1:8080/health || echo nepavyko)"
echo "Išeinančio srauto IP (jį mato PDBIS): $(curl -s https://api.ipify.org || echo nepavyko)"
echo "Domeno patikra:      $(curl -s --max-time 20 https://$DOMAIN/health || echo 'dar nepavyko (DNS ar sertifikatas dar neparuoštas)')"
if [ -n "$NEWSECRET" ]; then
  echo
  echo "RELAY_SECRET (išsaugokite saugiai; bus reikalingas Supabase paslaptyse; antrą kartą šio skripto jo nerodys):"
  echo "$NEWSECRET"
fi
echo
echo "PDBIS raktus įrašysite vėliau: nano /etc/pdbis-relay.env, tada: systemctl restart pdbis-relay"
