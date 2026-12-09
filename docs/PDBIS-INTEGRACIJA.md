# Metinių apžiūrų eksportas į PDBIS (planuojustatau.lt) – planas

Šaltinis: https://www.planuojustatau.lt/lt/pdbapi. Techninė specifikacija (OpenAPI 1.8.0, vieša): `docs/pdbis/openapi-1.8.0.json` (testavimo aplinka `https://pdb.eptptest.lt/api`, gamyba `https://pdb.planuojustatau.lt/api`).

## Ką leidžia API
Rolė **`technical_inspections`** (pastato techninė priežiūra) per API gali: kurti ir tvarkyti **techninės apžiūros aktus**, parengties šildymo sezonui aktus (`hps-act`), šildymo ir KV sistemų priežiūros darbus (`hhws-maintenance/works`), šilumos skaitiklių rodmenis, statinių auditus, nurodymus, kitus dokumentus, failus (nuotraukas).

## Prieiga (tai turi padaryti įmonės atstovas)
1. Testavimo aplinka: laiškas **agentura@ssva.lt**, temos antraštėje „Dėl prieigos prie PDBIS testavimo aplinkos integracijų sąsajos (API)“.
2. Gamyba: užpildyti **PDBIS API prieigos prašymo formą** (visi laukai privalomi) + laisvos formos prašymą, **pasirašytą oficialaus įmonės atstovo**, siųsti agentura@ssva.lt. Nagrinėjama per 3 darbo dienas. Prašoma rolė: **Pastato techninė priežiūra (TECHNICAL_INSPECTIONS)**. Jei įmonė ir valdo pastatus – papildomai **BUILDING_MANAGEMENT**.
3. Gaunama **API raktų pora** (`x-api-auth-name`, `x-api-auth-key`). Pagalba: pdbis@ssva.lt.
4. Kiekvienai užklausai reikia: pastato **unikalaus numerio be brūkšnelių** (`x-building-unique-number`) ir **asmens, kurio vardu atliekami veiksmai, asmens kodo** (`x-person-code`).
5. **Sutartis:** techninis prižiūrėtojas pastatą pasiekia tik jei pastato valdytojas užregistravo galiojančią paslaugų teikimo sutartį. Prižiūrėtoją prie pastato priskiria `POST /technicians` (arba portale).
6. **Statinis IP:** prašymo formoje nurodomas serverio IP, iš kurio bus kreipiamasi (patikslinti formoje).

## Eksporto eiga (iš API aprašo)
1. Nuotraukos į PDBIS: `POST /files/upload` → grąžina failo ID.
2. (Neprivaloma) `GET /btd/relevant` – pastato techniniai duomenys (elementų šablonas).
3. Sukuriamas aktas: `POST /inspection-reports` (arba `/draft` – automatiškai užpildo elementus).
4. `GET /inspection-reports/signers` → `POST /inspection-reports/signer/add/{id}` – nurodomi pasirašantys asmenys.
5. `POST /inspection-reports/confirm/{id}` – patvirtinama pasirašymui.
6. **Pasirašoma elektroniniu parašu PDBIS portale** (per API pasirašyti negalima).
Būsenos: JUODRAŠTIS → PATVIRTINTAS → PASIRAŠYTAS. Juodraštį galima keisti (`PUT`) ir trinti. Pasirašytam aktui klaidoms taisyti – nauja versija (`new/version/{id}`).
Apribojimas: 60 užklausų per minutę per resursą. Būtina išsaugoti grąžintą akto ID (pas mus: `annual_act.pdbis.id`).

## Mūsų duomenų atitikimas (metinė apžiūra → `POST /inspection-reports`)
| PDBIS laukas | Mūsų šaltinis | Pastaba |
|---|---|---|
| `uniqueNumber` | `annual_act.general.unique_no` | siųsti **be brūkšnelių** (2190-0002-9019 → 219000029019) |
| `date` | `annual_act.general.date` | ISO 8601 su laiko zona |
| `type` | „Yearly“ | |
| `purpose` | `general.purpose` | |
| `representedOrganization` | nustatymų organizacija | |
| `files` (apžvalginės) | pastato nuotraukos | pirma įkeliamos per `/files/upload` |
| `inspectionMaintenanceElements[]` | `sections[].items[]` | kiekvienas mūsų elementas turi atitikti PDBIS **priežiūros elemento klasifikatoriaus ID** |
| …`hasDefects` | `status === 'defects'` | `ok` → false; `skip` → neįtraukiamas |
| …`description` | `item.text` | defektų aprašymas |
| …`recommendation` | `item.rec` | |
| …`files` | `photos.ref = item.id` | |
| …`inspectionMaintenanceEvaluations[]` | **naujas** | PDBIS reikalauja elemento rizikos vertinimų (kategorijos pagal klasifikatorių, įvertis 1/2/3/0). Mūsų akte jų **nėra** |
| `userDefinedName` („Kita“, id 40) | papildomi `x_` elementai | iki 30 simbolių |

## Ko trūksta mūsų sistemoje
1. **Klasifikatoriai** (`GET /classifiers/building-maintenance-elements`, `/evaluation-categories`) – prieinami tik su raktais. Reikia sudaryti žemėlapį: mūsų šablono elementas → PDBIS elemento ID.
2. **Rizikos vertinimai** kiekvienam elementui: pridėti prie apžiūros lentelės pasirinkimą (pvz. 1/2/3), DI gali pasiūlyti pagal defektus.
3. **Pasirašančių asmenų** pasirinkimas ir techninio prižiūrėtojo **asmens kodas** (saugomas tik serveryje / duomenų bazėje, ne kliente ir ne repozitorijoje).
4. **Eksporto mygtukas** akto skiltyje, būsena (neeksportuota / juodraštis PDBIS / patvirtinta), PDBIS ID saugojimas, klaidų rodymas.

## Serveris su statiniu IP
Programa veikia naršyklėje + Supabase (jos funkcijų IP kinta), todėl PDBIS iškvietimas turi eiti per **atskirą nedidelį serverį su pastoviu IP** („perdavimo“ serveris):
- Naršyklė → Supabase funkcija `pdbis-export` (tikrina vartotoją, parengia duomenis) → **serveris su statiniu IP** → PDBIS.
- API raktai ir asmens kodas laikomi **tik serveryje** (aplinkos kintamieji), niekada kode / kliente.
- Variantai: (A) nuomojamas serveris su statiniu IP (maždaug 4–6 € per mėn.); (B) įmonės kompiuteris / serveris su pastoviu IP iš interneto tiekėjo (mokamas statinio IP priedas). Rinktis pagal tai, ar jau yra statinis IP.

## Etapai
1. Prieiga: prašymas + testavimo raktai (atstovas).
2. Serveris su statiniu IP (perdavimo programa, saugus ryšys su Supabase).
3. Klasifikatorių atsiuntimas ir elementų žemėlapis; rizikos vertinimų laukai apžiūroje.
4. Eksportas į testavimo aplinką: nuotraukos → aktas (juodraštis) → pasirašantieji → patvirtinimas.
5. Gamybos raktai; pirmi aktai realiems pastatams; vėliau – parengties šildymo sezonui aktai (`hps-act`) ir ŠP duomenys (`hhws-maintenance`).
