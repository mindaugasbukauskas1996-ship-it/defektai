// PDBIS „perdavimo“ serveris: veikia serveryje su statiniu IP ir persiunčia užklausas į PDBIS API.
// Pridėjimas API raktų (jie laikomi TIK šio serverio aplinkos kintamuosiuose) – kad jų nematytų nei naršyklė, nei Supabase.
// Be priklausomybių (Node 18+). HTTPS tvarko priekyje stovintis Caddy (žr. README.md).
//
// Aplinka (/etc/pdbis-relay.env):
//   RELAY_SECRET   – bendras slaptas raktas, kurį siunčia Supabase funkcija (antraštė x-relay-secret)
//   PDBIS_BASE     – https://pdb.eptptest.lt/api (testas) arba https://pdb.planuojustatau.lt/api (gamyba)
//   PDBIS_API_NAME, PDBIS_API_KEY – gauti iš PDBIS (x-api-auth-name / x-api-auth-key)
//   PORT           – numatyta 8080 (klausoma tik 127.0.0.1)
//
// Naudojimas: <kvietimas į relay>  /integrations/...  tuo pačiu keliu kaip PDBIS; kviečiantis siunčia tik
//   x-relay-secret, x-building-unique-number, x-person-code (+ turinį). Relay prideda API raktus ir persiunčia.

import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8080);
const BASE = new URL(process.env.PDBIS_BASE || 'https://pdb.eptptest.lt/api');
const API_NAME = process.env.PDBIS_API_NAME || '';
const API_KEY = process.env.PDBIS_API_KEY || '';
const SECRET = process.env.RELAY_SECRET || '';
if (!SECRET || SECRET.length < 24) { console.error('RELAY_SECRET būtinas (bent 24 simboliai)'); process.exit(1); }
if (!API_NAME || !API_KEY) console.warn('PDBIS_API_NAME / PDBIS_API_KEY nenustatyti – PDBIS atmes užklausas');

// Leidžiami keliai (kad per relay nebūtų galima kreiptis į kitus PDBIS resursus)
const ALLOWED = [
  /^\/integrations\/files(\/|$)/, /^\/integrations\/inspection-reports(\/|$)/, /^\/integrations\/btd(\/|$)/,
  /^\/integrations\/classifiers\//, /^\/integrations\/technicians(\/|$)/, /^\/integrations\/building-info(\/|$)/,
  /^\/integrations\/hps-act(\/|$)/, /^\/integrations\/hhws-maintenance(\/|$)/, /^\/integrations\/contracts(\/|$)/,
  /^\/integrations\/documents(\/|$)/
];
const FORWARD_HEADERS = ['content-type', 'content-length', 'accept', 'x-building-unique-number', 'x-person-code'];

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

// paprastas dažnio ribojimas: iki 120 užklausų per minutę
const hits = [];
const limited = () => { const now = Date.now(); while (hits.length && now - hits[0] > 60000) hits.shift(); hits.push(now); return hits.length > 120; };

http.createServer((req, res) => {
  const t0 = Date.now();
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/health') return send(res, 200, { ok: true });
  if (!safeEq(req.headers['x-relay-secret'] || '', SECRET)) return send(res, 401, { message: 'UNAUTHORIZED' });
  if (limited()) return send(res, 429, { message: 'RATE_LIMIT' });
  if (!ALLOWED.some(rx => rx.test(url.pathname))) return send(res, 403, { message: 'PATH_NOT_ALLOWED' });

  const headers = {};
  for (const h of FORWARD_HEADERS) if (req.headers[h]) headers[h] = req.headers[h];
  headers['x-api-auth-name'] = API_NAME;
  headers['x-api-auth-key'] = API_KEY;
  const lib = BASE.protocol === 'http:' ? http : https;
  const target = { protocol: BASE.protocol, hostname: BASE.hostname, port: BASE.port || undefined, method: req.method, path: BASE.pathname.replace(/\/$/, '') + url.pathname + url.search, headers, timeout: 60000 };
  const up = lib.request(target, r => {
    res.writeHead(r.statusCode || 502, { 'content-type': r.headers['content-type'] || 'application/json', ...(r.headers['retry-after'] ? { 'retry-after': r.headers['retry-after'] } : {}) });
    r.pipe(res);
    r.on('end', () => console.log(`${new Date().toISOString()} ${req.method} ${url.pathname} -> ${r.statusCode} ${Date.now() - t0} ms`));   // raktų ir asmens kodų neregistruojame
  });
  up.on('timeout', () => up.destroy(new Error('timeout')));
  up.on('error', e => { if (!res.headersSent) send(res, 502, { message: 'UPSTREAM_ERROR', detail: e.message }); else res.end(); });
  req.pipe(up);
}).listen(PORT, '127.0.0.1', () => console.log(`PDBIS relay klauso 127.0.0.1:${PORT} → ${BASE.origin}${BASE.pathname}`));
