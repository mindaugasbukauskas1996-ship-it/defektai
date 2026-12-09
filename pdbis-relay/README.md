# PDBIS perdavimo serveris (DigitalOcean, statinis IP)

Mažas Node.js serveris, kuris iš **statinio IP** persiunčia užklausas į PDBIS API ir prideda API raktus. Raktai laikomi tik čia (aplinkos faile), ne programoje ir ne Supabase.

Kelias: naršyklė → Supabase funkcija → **šis serveris** (HTTPS, slaptas raktas) → PDBIS.

## 1. DigitalOcean serveris (Droplet) – daro vartotojas
1. Paskyra digitalocean.com (apmokėjimo duomenis suveda pats vartotojas).
2. **Create → Droplets.** Region: **Frankfurt (FRA1)** arba Amsterdam. Image: **Ubuntu 24.04 LTS**. Plan: **Basic, Regular, ~$6/mo (1 GB RAM)** – pakanka (4 $ planas irgi tinka). Authentication: **SSH key** (arba slaptažodis, jei SSH raktų nenaudojate). Hostname: `pdbis-relay`.
3. **Statinis IP:** Droplet viešasis IPv4 išlieka tas pats, kol serveris neištrintas. Patikimiau – **Networking → Reserved IPs → Assign** (nemokama, kol priskirta); tada IP išlieka net perkūrus serverį. Šį IP nurodykite PDBIS prašymo formoje.
4. **Domenas HTTPS:** sukurkite DNS įrašą `pdbis.<jūsų-domenas>` (A įrašas į serverio IP), pvz. `pdbis.manobustas.lt`. Be domeno saugaus HTTPS neturėsime.

## 2. Serverio paruošimas (vieną kartą, per SSH)
```bash
apt update && apt install -y ufw caddy nodejs npm
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
mkdir -p /opt/pdbis-relay && cd /opt/pdbis-relay
# nukopijuokite server.js į šį aplanką (scp / git clone)
```
Node reikia 18+ (`node -v`). Jei senesnė – įdiekite per `nodesource`.

Aplinkos failas `/etc/pdbis-relay.env` (teisės `chmod 600`):
```
RELAY_SECRET=<ilga atsitiktinė eilutė, bent 32 simboliai>
PDBIS_BASE=https://pdb.eptptest.lt/api
PDBIS_API_NAME=<iš PDBIS>
PDBIS_API_KEY=<iš PDBIS>
```
Į gamybą pereinama pakeitus tik `PDBIS_BASE` į `https://pdb.planuojustatau.lt/api` ir raktus.

Paslauga `/etc/systemd/system/pdbis-relay.service`:
```
[Unit]
Description=PDBIS relay
After=network.target
[Service]
EnvironmentFile=/etc/pdbis-relay.env
ExecStart=/usr/bin/node /opt/pdbis-relay/server.js
Restart=always
User=nobody
[Install]
WantedBy=multi-user.target
```
```bash
systemctl daemon-reload && systemctl enable --now pdbis-relay
```
Caddy (`/etc/caddy/Caddyfile`) – automatinis HTTPS:
```
pdbis.manobustas.lt {
  reverse_proxy 127.0.0.1:8080
}
```
`systemctl reload caddy`. Patikra: `https://pdbis.manobustas.lt/health` → `{"ok":true}`.

## 3. Naudojimas
Kiekviena užklausa turi antraštę `x-relay-secret: <RELAY_SECRET>`; keliai tokie patys kaip PDBIS (`/integrations/...`). Kviečiantis siunčia tik `x-building-unique-number`, `x-person-code` ir turinį – raktus prideda relay. Leidžiami tik nurodyti keliai (failai, apžiūros aktai, klasifikatoriai, BTD, techniniai prižiūrėtojai ir kt.).

## 4. Saugumas
- `RELAY_SECRET` ir PDBIS raktai – tik `/etc/pdbis-relay.env` (ir Supabase paslaptyse – tik `RELAY_SECRET`).
- Relay klauso tik `127.0.0.1`; viešai pasiekiamas tik per Caddy HTTPS.
- Žurnale nėra raktų ir asmens kodų (tik metodas, kelias, kodas, trukmė).
- Reguliariai: `apt update && apt upgrade`.
