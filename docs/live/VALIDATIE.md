# Validatie — 15 november 2026

Gebouwd en getest in een geïsoleerde lokale werkbranch, zonder productie-env, echte persoonsgegevens of betaalde diensten.

- Volledige suite: **211 tests geslaagd, 26 testbestanden**. Hiervan 20 Live-tests: domeinvalidatie, toegangscontrole, SQL/service-integratie, AI-commit, antwoordafscherming, retries, sluiten, kopiëren, transportfouten en time-outs.
- TypeScript: geslaagd.
- Gerichte ESLint op alle nieuwe Live-code: geslaagd.
- Next-productiebuild: geslaagd; nieuwe routes aanwezig. Finalebuild controleert expliciet dat de private vraagbank niet in publieke JavaScript zit.
- Negen HTTP-grenscontroles: geslaagd, waaronder ontbrekende/verkeerde Origin, ontbrekend gasttoken, ongeldige JSON, admin zonder login, private export zonder token, onbekend event en ETag 304.
- Browser: daadwerkelijke gaststem 4 opgeslagen en bevestigd; deelnemer- en projectorscherm visueel beoordeeld. Nieuwe timeout/reconciliatiecode heeft transporttests; netwerkverlies midden in de React-interactie moet nog in de generale repetitie worden geoefend.

## Lokale HTTP-cohorten

Iedere journey omvat join, stemmen en dezelfde stem opnieuw versturen. Bestaande teststemmen zijn in de verwachte eindtelling meegenomen. Database: in-memory PGlite, één poolverbinding. Webserver: lokale Next-productiebuild.

| Cohort | Gelijktijdige journeys | Fouten | Dubbele stemmen | p95 journey | Totaal incl. cachecontrole |
|---|---:|---:|---:|---:|---:|
|250|25|0|0|355ms|5,217s|
|1.000|50|0|0|516ms|11,584s|
|2.000|100|0|0|972ms|20,171s|

De ruwe rapporten staan naast dit document als `rehearsal-250.json`, `rehearsal-1000.json` en `rehearsal-2000.json`.

**Dit bewijst geen capaciteit van 1.000 gelijktijdige deelnemers op de uiteindelijke hosting.** Het bewijst wel correcte HTTP-verwerking en totalen voor deze cohorten. PGlite serialiseert databasewerk. Een echte PostgreSQL-/serverless-proef met 1.000 gelijktijdige gasten, langlopende verversing, werkelijke poollimieten, racecondities en locatie-WiFi blijft een vrijgavevoorwaarde. De aanwezige Docker-daemon was niet gestart; er is geen andere database geïnstalleerd of productie gebruikt.

Nog te doen: echte operatorlogin in preview, strikte close/vote-concurrentie op echte PostgreSQL, langere pollbelasting, mobile netwerkuitval, databasebackup/retentie en productie-uitrol. Geen van deze stappen is als geslaagd gerapporteerd.
