# Windows desktop lifecycle — ověření 11. 12. 2026

**PASS pro skutečný přechod z buuk e3e54a4c na kandidáta 944a9640.**
Na jednorázovém Windows runneru proběhla skutečná instalace zástupců, spuštění
produkční aplikace, aktualizace, zastavení, restart, automatická záloha a start
obnovené kopie. Produkční skripty se pro test neupravovaly.

## Provenance a neměnné důkazy

| Údaj | Hodnota |
|---|---|
| Výchozí produkční commit | `e3e54a4c3f367812a5773d55c2816396b745e32f` |
| Výchozí strom | `85181bf59df516333a89d547ee37d415440fb11e` |
| Cílový produkční commit | `944a9640064e2cdcc3af79510f38a58b4d04411f` |
| Cílový strom | `c64965034457ab6189120f785c2c7dd70280a826` |
| Diagnostický commit | `f250ee579a76c066047d373cf3e5f89a7040d08a` |
| Úspěšný run / job / attempt | `48856212640` / `150234550805` / `1` |
| Runtime | Windows PowerShell `5.1.26100.33822`, Node `24.23.0`, npm `11.21.3`, Next.js `16.5.0` |
| Trvání celého jobu | 4 minuty 5 sekund |

[Dokončený job](https://github.com/Jasmetk0/FinanceOS/actions/runs/48856212640/job/150234550805)
a [artifact 16560906701](https://github.com/Jasmetk0/FinanceOS/actions/runs/48856212640/artifacts/16560906701)
obsahují `result.json` s `ok: true`, protokoly fází, finanční exporty,
kontrolu zdrojů a checkpointu.

Použitý kód je připnutý na diagnostický commit:

- [PowerShell driver](https://github.com/Jasmetk0/FinanceOS/blob/f250ee579a76c066047d373cf3e5f89a7040d08a/tests/installed-desktop-rehearsal.ps1)
- [Helper pro skutečné HTTP, exporty a SQLite](https://github.com/Jasmetk0/FinanceOS/blob/f250ee579a76c066047d373cf3e5f89a7040d08a/tests/fixtures/desktop-rehearsal-evidence.mjs)
- [Diagnostický workflow](https://github.com/Jasmetk0/FinanceOS/blob/f250ee579a76c066047d373cf3e5f89a7040d08a/.github/workflows/installed-desktop-rehearsal.yml)

Workflow ověřil pouze tyto tři diagnostické změny proti cílovému produkčnímu
commitu. Každá aplikační fáze ověřila přesný Git HEAD, čistý checkout a shodu
12 kritických produkčních blobů. Launcher se skutečně změnil z blobu
`722d847150a95747074b6a13138d01a268b5c75d` na
`5db2e829ac988fbc76aa2415eabf518df424a75f`. Stažené kopie odpovídaly zdrojům
dané revize; textové porovnání zohlednilo BOM a konce řádků, které mění
samotný produkční bootstrap.

## Provedený řetězec

1. Soukromý lokální bare Git origin měl buuk na přesném výchozím commitu.
   Klient začínal bez `node_modules` a `.next`. Skutečný
   `INSTALL_DESKTOP_LAUNCHER.cmd` vytvořil zástupce na ploše jednorázového runneru.
   Existující FinanceOS zástupce se předem odmítly; skutečné COM cíle,
   argumenty a pracovní adresáře se zkontrolovaly.
2. Skutečný `.lnk` se spustil přes Windows ShellExecute. Instalovaný bootstrap
   načetl aktuální bootstrap a launcher z origin/buuk. Launcher provedl skutečné
   `npm ci`, `npm run build` a `npm run start`. Health, dashboard a ruční finanční
   API odpovídaly z reálného serveru v režimu Stable.
3. Přes existující API vznikla syntetická CZK data. Následoval skutečný Stop
   zástupce a restart výchozí revize. Případná denní záloha vytvořená před seedem
   se po zastavení uchovala v evidence. Po restartu skutečný worker po běžném
   30sekundovém odkladu vytvořil zálohu naplněných dat. Prošla produkčním
   validátorem i úplným porovnáním exportovaných kolekcí.
4. Pouze lokální origin/buuk se posunul na cílový commit. Stejný instalovaný Start
   zástupce provedl fetch, fast-forward, zastavení starých vlastních procesů,
   checkpoint, instalaci nového lockfile, čistý build a start cílové aplikace.
5. Skutečný Stop zástupce a další Start ověřily zastavení a opětovné použití
   aktuálního buildu. Celkem prošlo **9 spuštění skutečných zástupců: 5 Start
   a 4 Stop**.
6. Produkční recovery helper vytvořil kopii skutečného předaktualizačního
   checkpointu. Kopie databáze se spustila stejným instalovaným zástupcem
   v dalším izolovaném Stable profilu na cílovém kódu. Build značky, klíče ani
   přístupové údaje se nepřenášely; launcher si vlastní stav vytvořil znovu.

Každý živý listener musel být pouze na `127.0.0.1:3000` a jeho PID patřit do
stromu skutečného serveru z produkčního PID souboru. Kontrola zahrnovala server,
npm/Node potomky a sync worker. Po update musely staré identity zaniknout; po Stop
se navíc ověřil volný port a nedostupnost HTTP. Cleanup ověřil zánik zaznamenaných
vlastních procesů a odstranil vytvořené testové soubory a zástupce. Čekání měla
konečné limity.

## Build a závislosti

| Fáze | BUILD_ID | Ověřený vztah |
|---|---|---|
| Výchozí čistá instalace | `2cBSd3YIMKMZxsqX3koRI` | Nový skutečný build |
| Restart výchozí revize | `2cBSd3YIMKMZxsqX3koRI` | Stejný build znovu použit |
| Aktualizace na kandidáta | `9sQXh6QVhSlbkejckXjQe` | Nový build, odlišný od výchozího |
| Restart kandidáta | `9sQXh6QVhSlbkejckXjQe` | Stejný build znovu použit |
| Obnovený samostatný profil | `9roSMY87Fw4aia78dnREs` | Vlastní nový build kandidáta |

Skutečný SHA-256 lockfile a zapsaný hash instalovaných závislostí byly shodné:

- Výchozí revize: `A2816CB222F8DB2176491C855A944BF2BAC1E2053D5356A295B4F1BC8998053E`.
- Kandidát: `EA02684EB9F06877F54B091097D293B34D3C161F0CB3F015D6F47FA4CA6A24AC`.

Log potvrzuje skutečné `npm ci` při čisté instalaci, aktualizaci i startu
obnoveného profilu. Při obou restartech stejné revize potvrzuje opětovné použití
závislostí i produkčního buildu. `built.sha` vždy souhlasil s Git HEAD.

## Finanční baseline a přesné porovnání

Fixture obsahovala ruční zůstatek **10 000,25 CZK**, příjem **1 234,56 CZK**
a výdaj **−234,56 CZK**. Při prvním restartu ještě na výchozím kódu se výslovně
ověřil existující startup backfill přesně dvou vytvořených manuálních transakcí:
`flow_scope: legacy` se změnil na `not_applicable`. Ostatní hodnoty zůstaly
stejné. **Teprve potom se pořídila srovnávací baseline pro update.**

Od této baseline se porovnávaly všechny hodnoty a identifikátory řádků včetně
metadat; řazení řádků a klíčů JSON nehrálo roli. Při aktualizaci, denní záloze,
restartu kandidáta, kontrole SQLite checkpointu a startu obnovené kopie se již
nepovolovala žádná normalizace finančních polí.

| Exportovaná kolekce | Počet řádků v baseline |
|---|---:|
| accounts | 2 |
| assets | 0 |
| holdings | 0 |
| transactions | 2 |
| snapshots | 2 |
| assetPrices | 0 |
| providerSyncState | 0 |
| krakenTradeLedger | 0 |
| planTargets | 0 |
| planSettings | 0 |
| investmentJournal | 0 |
| connections | 0 |

Všech **12 kolekcí** prošlo přesnou shodou; devět z nich bylo v tomto konkrétním
manuálním fixture prázdných. Dashboard vracel HTTP 200 a finanční API zůstatek
10 000,25 CZK i po aktualizaci a obnově.

## Checkpoint a obnova

Launcherem vytvořený checkpoint měl `integrity_check: ok`, platné cizí klíče
a samostatný rollback journal formát `delete`, bez závislosti na WAL souboru.
Manifest obsahoval přesné výchozí a cílové revize z tabulky provenance.
Checkpoint měl 188 416 bytů.

SHA-256 původního checkpointu před obnovou i po spuštění obnovené kopie:

`61fb6b61b3f0611c6a91a424640df9fac70fb21d4e7cbc1904f9547ea49ba28b`

Recovery helper vytvořil kopii se stejným hashem. Obnovený server spustil cílový
kód nad kopií předaktualizačních dat; všech 12 kolekcí opět souhlasilo.
Původní checkpoint zůstal nezměněný.

## První pokus a korekce testovacího prostředí

[Původní job 150224484774](https://github.com/Jasmetk0/FinanceOS/actions/runs/48853354942/job/150224484774)
na diagnostickém commitu `44e9ce1992f5245a7a56a6e52cd6c2b0a33cbef5`
dokončil instalaci zástupců, ale první Start překročil 360sekundový limit.
[Čtecí job 150230585083](https://github.com/Jasmetk0/FinanceOS/actions/runs/48855090339/job/150230585083)
vypsal logy z [artifactu 16559417985](https://github.com/Jasmetk0/FinanceOS/actions/runs/48853354942/artifacts/16559417985).
Bootstrap i Node/SQLite preflight prošly. Ještě před npm a buildem launcher
ohlásil nedostupný `Get-FileHash`; chybový dialog držel proces do watchdogu.
Update ani recovery v tomto pokusu neproběhly.

Úspěšný běh zachoval i kontrolní probe původního prostředí: driver PowerShell
7.6.10 předal potomku Windows PowerShell 5.1 svoji `PSModulePath`, v níž se
nabízela Utility 7.0.0.0 před Utility 3.1.0.0; `Get-FileHash` nebyl dostupný.
Driver spuštěný přímo jako Windows PowerShell 5.1 předal odpovídající moduly
Utility 3.1.0.0 a tentýž potomek funkci nalezl. Korigoval se pouze diagnostický
driver; žádná náhrada funkce ani změna produkčního launcheru nebyla použita.

## Rozsah výsledku

Test použil soukromé dočasné `LOCALAPPDATA`, skutečný Stable profil a lokální
bare Git origin. `FINANCEOS_DATA_DIR` se nepoužívalo; produkční launcher tento
přepis správně odmítá. Nikam se nepushovaly fixture větve.

Výsledek se týká uvedených přesných revizí. Nedokládá běh na Radimově konkrétním
PC, jeho instalaci ani staré soukromé logy. Nepoužil broker credentials,
neověřoval zachování privátních DPAPI klíčů, výchozí asociaci prohlížeče
(`FINANCEOS_NO_BROWSER=1`), síťový/credential přístup updateru ke GitHubu ani
downgrade. Obnovenou kopii obsluhoval cílový kód. Diagnostické workflow a helpery
jsou oddělené od produkčních změn.
