# SAAF Live — publieksmodule

Deze module draait in het bestaande Next.js-portaal, onder de bestaande portallicentie. Er is niets naar productie gemigreerd of gedeployed.

## Schermen

- `/live`: korte eventcode invoeren; geen GitHub-account nodig.
- `/live/<code>`: stemmen, bevestiging en onthulde resultaten.
- `/live/<code>/screen`: projectorscherm met QR, aantallen en AI-tegen-zaal-score.
- `/admin/live`: eigen bijeenkomsten beheren en nieuwe bijeenkomsten maken.
- `/admin/live/<id>`: vragen voorbereiden, AI-antwoord vastleggen, openen/sluiten/onthullen, exports en kopiëren.

GitHub-login blijft verplicht voor operators. De normale org-lidmaatschapscontrole geldt ook voor hen. `LIVE_CREATORS` is een komma-gescheiden lijst van GitHub-gebruikersnamen die events mogen maken (standaard `MSACC`). Een eigenaar voegt operators per event toe. Alleen eigenaar en `MSACC` kunnen operators of eventmetadata veranderen. Dit verleent geen toegang tot andere portaalgegevens.

## Data en spelregels

Eigen Prisma-tabellen: `LiveEvent`, `LiveQuestion`, `LiveParticipant`, `LiveResponse`, `LiveRateWindow`. Zonder afgeschermde invoer worden geen namen of e-mails gevraagd aan gasten; met afgeschermde invoer alleen via de optionele contactkaart. Een willekeurig token in een HttpOnly/SameSite-cookie is aan één event gekoppeld; de database bewaart alleen de hash. Het is één antwoord per browserprofiel en vraag, geen gegarandeerde één-persoon-één-stemmeting. Meerdere apparaten/gewiste cookies kunnen extra deelnames opleveren.

Vraagtypes: `choice`, `scale` (gehele waarden 0–10, configureerbaar bereik), `quiz`. Vraagstatus: `draft → open → closed → revealed`. Een vraag gaat maar één keer open. Kopieer de bijeenkomst voor een nieuwe ronde. Server-side rijlocks ordenen stemmen en sluiten; een database-uniciteitsregel voorkomt dubbele stemmen. Alleen de actieve vraag is beschrijfbaar. Een gedeeltelijk unieke index staat maximaal één open vraag per event toe.

Bij quizvragen legt de organisator eerst het gecontroleerde juiste antwoord met bron vast. Het AI-antwoord komt uit een echte, bewaarde modelrun; model/datum/runverwijzing zijn verplicht. De commit is SHA-256 van `[question_id, answer, random_nonce]`; nonce en antwoord blijven geheim tot onthullen. Het aanpassen van een conceptvraag wist de AI-commit zodat de vraag opnieuw aan AI moet worden gesteld. Een kopie neemt geen AI-commits over.

Eén punt voor een juist antwoord. De unieke grootste zaalkeuze speelt tegen het vastgelegde AI-antwoord. Gedeelde eerste plaats: nul zaalpunten. Zonder zaalantwoorden telt de vraag niet voor beide partijen. Geen snelheidspunten. De claim is “AI-antwoord vooraf vastgelegd”; het systeem bewijst niet dat een operator het antwoord werkelijk door een model liet maken, daarom moet de bronrun bewaard blijven.

De synthetische oefenset bevat acht peilingen en vijf quizvragen en wordt atomair geïmporteerd in een apart testevent. De browserbundel bevat geen vraagbank met oplossingen. De echte vragen komen via de private import in de database.

## Export voor de video

Alleen **onthulde** vragen worden geëxporteerd. JSON en CSV bevatten vraagtekst, antwoordaantallen, sluitmoment, responsaantal en sponsor; nooit individuele gastantwoorden of tokens. Elke vraag heeft `schema_version:"1.0"`, `event_id`, `event_code`, `question_id`, `question`, `type`, `closed_at`, `response_count`, `counts:[{value,label,count}]`, `sponsor`. Quizvragen bevatten ook juiste/AI-antwoorden, commitment, nonce en score. De envelop heeft `questions:[...]`.

- Ingelogde operator: `GET /api/admin/live/<id>/export` (JSON), `?format=csv`.
- Automatische productie: `GET /api/live/<code>/export` met `Authorization: Bearer <event-token>`.
- De event-token is HMAC-SHA256 van `saaf-live-export:<code>` met serversecret `LIVE_EXPORT_SECRET` (minimaal 32 tekens). Dezelfde functie staat in `src/lib/live/security.ts`. Stel dit secret via het hosting-secretbeheer in; plaats het nooit in een URL, clientbundle, git of log. Geef de filmproductie alleen de afgeleide event-token.
- Zonder geconfigureerd secret weigert de machine-export alle verzoeken. Browserexports blijven via operatorlogin werken.

Percentages gelden voor **ontvangen antwoorden**, niet voor de hele zaal. Voor-/nameting toont twee responsgroepen; dit is geen bewezen individuele leerwinst. Resultaten zijn na sluiting onveranderlijk via de API.

## Lokale proef zonder productiedatabase

`prisma.config.ts` van het bestaande portaal kan productie-credentials prefereren. Gebruik voor Live-repetities nooit een kale `prisma db push`, kopieer geen productie-env en voer geen productiemigratie uit.

```sh
npm ci
npm run live:test-db
```

Dit start een in-memory PostgreSQL/PGlite-server op `127.0.0.1:55432`, met alleen de Live-tabellen. Alle data verdwijnen bij stoppen. In een tweede terminal:

```sh
LIVE_TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55432/saaf_live_test npm run live:seed:test
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55432/saaf_live_test DATABASE_POOL_MAX=1 NEXTAUTH_URL=http://127.0.0.1:3100 NEXTAUTH_SECRET=synthetic-rehearsal-no-real-accounts npm run dev -- --hostname 127.0.0.1 --port 3100
```

Open `/live/test-saaf-8dec` en `/live/test-saaf-8dec/screen`. De eerste schaalvraag staat open. Dit is een synthetische publieksproef; de PGlite-proef heeft geen echte gebruikers of GitHub-login. Stop bij deze single-connection PGlite-proef eerst de webserver; gebruik daarna bijvoorbeeld `LIVE_TEST_DATABASE_URL=... npm run live:control:test -- test-saaf-8dec close 1` en `reveal 1`, en start de webserver opnieuw. Bedien verdere vragen via dit servicescript in dezelfde geïsoleerde database; de normale host-UI gebruikt echte autorisatie en bevat geen ontwikkelachterdeur.

Voor een eigen echte lokale PostgreSQL-testdatabase: databasepad moet `saaf_live_test` of `saaf_live_test_<suffix>` zijn, host moet localhost zijn. `npm run live:migrate:test` past alleen de meegeleverde, additieve Live-SQL toe. `prisma.live.config.ts` biedt eveneens een expliciet lokale configuratie. Beide weigeren externe/productionachtige doelen.

## Testen en capaciteit

```sh
npm run test:live
npm test
npm run build
LIVE_LOAD_CLIENTS=250 LIVE_LOAD_CONCURRENCY=50 npm run live:load
```

`live:load` gebruikt echte HTTP-join/vote-routes en cookies, herhaalt elke stem, controleert totalen en schrijft `.live-test/load-report.json`. Alleen localhost en `test-`-eventcodes zijn toegestaan; maximaal 2.000 gasten, maximaal 2.000 workers. `LIVE_LOAD_CLIENTS=1000` of `2000` bepaalt de cohortgrootte; `LIVE_LOAD_CONCURRENCY` is het aantal gelijktijdige journeys. Cohortgrootte is **niet** hetzelfde als gelijktijdigheid.

PGlite heeft één databaseverbinding. Gebruik het voor SQL-/integratiejuistheid, niet om productiecapaciteit te claimen. Voor de grens van 1.000 gelijktijdige deelnemers moet nog een echte geïsoleerde PostgreSQL-/hostingrepetitie plaatsvinden: stempiek, 15 minuten gespreide polls, dezelfde geplande poollimieten, close/vote-races en herstel na netwerkuitval. Leg p95, fouten, gelijktijdigheid, providerlimieten en kosten vast. Go/no-go vóór 1 december; Mentimeter blijft beschikbaar.

De publieke status is één seconde server/CDN-gecachet, met ETag; gasten verversen gespreid ongeveer iedere vijf seconden, projector iedere 1,5 seconde. Verborgen tabs pauzeren. Schrijfverzoeken gebruiken origincontrole, begrensde input, gastauthenticatie en databasebrede rate-limits. `DATABASE_POOL_MAX` begrenst de gedeelde Prisma-pool per proces (standaard5, bereik1–20). Gebruik een poolende Postgres-URL bij serverless hosting.

## Productie-invoering en beheer

1. Laat code en additieve SQL reviewen; maak databasebackup en eigen previewdatabase. Behoud de bestaande portallicentie.
2. Pas `prisma/migrations/202611150001_saaf_live/migration.sql` gecontroleerd toe; deploy pas na expliciete projectvrijgave. De bestaande database heeft mogelijk geen Prisma-migratiebaseline: gebruik niet blind `migrate deploy`.
3. Configureer creators, exportsecret, databasepool en normale GitHub-auth. Voeg NOREA-operators met hun bestaande toegestane login toe.
4. Maak de echte bijeenkomst en importeer de symposiumset. Controleer bronvragen, AI-runs en projector. Maak géén teststemmen in de echte bijeenkomst; gebruik een aparte testcode.
5. Dagelijks/na events: verwijder verlopen `LiveRateWindow`-rijen (`expiresAt < now()`). Bepaal met de organisator een bewaartermijn voor gasten/individuele antwoorden. Er is nog geen automatische persoonsgegevensretentiejob.
6. Bij uitval: blijf op het laatst bevestigde antwoord, herverbind en controleer. Gebruik zo nodig de voorbereide Mentimeter-presentatie. Geen fictieve resultaten in de video.

De module schrijft geen productiegegevens en maakt geen clouduploads vanuit deze ontwikkelwerkbranch. De productie-uitrol, echte operatoraccounts, hostingcapaciteit en locatie-WiFi moeten nog worden vrijgegeven en getest.

## SAAF Presenter · 8 december

De telefoon is een invul-app. Een vraag verschijnt daar pas als de regie haar start, en blijft dan staan: de nieuwste vraag bovenaan, eerdere vragen per vragenronde, met het eigen antwoord erbij. Gaat een hele set tegelijk open, dan staat het hoogste nummer bovenaan (Q20 boven, Q14 onder): de lijst leest altijd van beneden naar boven. Deelnemers kunnen elke vraag de hele dag invullen of wijzigen. De telefoon toont geen uitslagen. Die staan alleen op het zaalscherm. Q34 is reserve. Een ronde waarin nog iets te beantwoorden is blijft uitgeklapt; alleen een eerder volledig beantwoorde ronde staat na herladen ingeklapt. Elke vraag verstuurt haar antwoord los van de andere, dus tijdens het versturen blijven de overige vragen te beantwoorden. Komt er net een vraag bij, dan verschuiven de kaarten: een tik in de eerste 0,7 seconde wordt niet verstuurd en de kaart meldt dat ("Tap your answer again"), zodat geen tik ongemerkt verdwijnt.

Een afgeschermde vraag (Q06, Q36, Q47) komt met `open` op de telefoons en blijft daar staan in de ronde waarin ze gesteld is (Q06 bij de SAAF-vragen, met het label "For you · not shown on the big screen"), niet meer vast bovenaan, ook nadat de regie haar sluit, een volgende vraag op het scherm zet of de volgende afgeschermde vraag opent. Deelnemers kunnen haar tot het einde van de bijeenkomst invullen of wijzigen. De tekst en de antwoorden komen niet op het zaalscherm, niet in de publieke API en niet in de filmexport; de publieke API geeft alleen het aantal vrijgegeven afgeschermde vragen (`private_released`), zodat een telefoon weet wanneer ze haar eigen lijst moet ophalen.

Met afgeschermde invoer aan toont de telefoon ook een optionele contactkaart "Stay involved.": twee vinkjes (vervolgonderzoek, pilot; minstens één), naam, werkmail, functie en organisatie, alle vier verplicht binnen de kaart. De kaart staat de hele dag onder de vragen als één knop en schuift naar boven zodra de laatste vraag van het draaiboek is vrijgegeven (`closing` in de publieke API). De gegevens staan in `LiveParticipant.profile` en zijn in de eigenarenexport gekoppeld aan de antwoorden van die deelnemer; de kaart zegt dat. De telefoon krijgt opgeslagen gegevens niet terug, alleen dat ze zijn opgeslagen.

### Regie-API (`/api/live/<code>/presenter`, Bearer-regietoken)

| Cue | Effect | Herhalen |
|---|---|---|
| `start` (`{question}`) | De cue voor de dag. Geeft een openbare peiling vrij als ze nog concept is en zet haar direct met live uitslag op het scherm. Antwoord: `status: "revealed"`, `accepting: true`, `active: true`, `display_results: true`. Werkt niet voor quiz- en afgeschermde vragen (409). | Veilig: zet de vraag terug op het scherm, de telling loopt door. |
| `open_panel` (`{panel}`) | Zet een hele set tegelijk op de telefoons zonder een vraag te tonen, bijvoorbeeld de welkomstvragen. | Veilig. |
| `close_panel` (`{panel}`) | Haalt alleen het setoverzicht van het scherm. | Veilig. |
| `present` (`{question}`) | Zet een vrijgegeven vraag zonder uitslag op het scherm. | Veilig. |
| `reveal`, `show` (`{question}`) | Oudere cues: uitslag tonen van een vrijgegeven vraag. Blijven werken voor eerdere Presenter-versies. Een quizvraag (AI tegen de zaal) sluit bij `reveal`. | Veilig. |
| `open`, `close` (`{question}`) | Voor quiz- en afgeschermde vragen. `open` werkt ook voor een peiling; `close` op een openbare peiling geeft 409. Van de vragen zonder set (Q06, Q36, Q47, reserves Q25–Q27, quizvragen) staat er één tegelijk op status open. | `open` veilig; een gesloten quiz- of afgeschermde vraag gaat niet opnieuw open (409). `close` op een afgeschermde vraag zet alleen de status op gesloten: de vraag blijft op de telefoons in te vullen tot het einde van de bijeenkomst. Alleen een quizvraag stopt met sluiten. |

Een openbare peiling sluit nooit: `accepting` is waar voor elke vrijgegeven peiling zolang de bijeenkomst live is, ook voor vragen die een eerdere versie had gesloten. Alleen het beëindigen van de bijeenkomst stopt de invoer. GET `?question=<code>` geeft onder meer `status`, `accepting`, `active`, `display_results` en `question` (ook bij een conceptvraag met tekst en opties; na de start met `counts`). GET `?panel=<key>` geeft `active` en de vragen van de set. De filmexport neemt gestarte en onthulde vragen op; `closed_at` is het moment tot waar de telling compleet is: het laatste antwoord of de onthulling. Zonder nieuwe antwoorden blijft die waarde gelijk.

### Oefenronde leegmaken

De eigenaar kan een beëindigde bijeenkomst heropenen (**Bijeenkomst heropenen**, actie `reopen`). Link, QR-code en regietoken blijven gelijk, gegeven antwoorden blijven bewaard en vrijgegeven peilingen en afgeschermde vragen nemen weer antwoorden aan. Een gesloten quizvraag blijft dicht.

De eigenaar kan in het beheer een oefenbijeenkomst leegmaken (**Oefenronde leegmaken**, actie `reset_rehearsal`). Dat werkt alleen als de eventcode met `test-` begint. Alle vragen gaan terug naar concept, oefenstemmen en oefendeelnemers worden gewist en een beëindigde oefenbijeenkomst staat weer live. Link, QR-code en regietoken blijven gelijk. Een echte bijeenkomst kan niet worden leeggemaakt.

De deelnemelink is publiek via HTTPS op het bestaande Vercel-portaal. Stel per Vercel-omgeving `LIVE_PUBLIC_ORIGIN` expliciet in op het canonieke adres (productie: `https://saaf-portal.vercel.app`). Stemverzoeken en de QR-code gebruiken die origin. In Vercel Preview is een afzonderlijke poolende Neon-URL in `LIVE_DATABASE_URL` verplicht. Productie kan de bestaande portalpool gebruiken of een eigen Live-pool. De browser van de deelnemer heeft geen Vercel-, GitHub- of Tailscale-login nodig. Controleer dat Deployment Protection de uiteindelijke openbare deelnemelink en bijbehorende API-routes laat passeren. Laat beheer achter de bestaande GitHub-login.

Activeer een aparte testbijeenkomst, open de definitieve QR-link op een telefoon met wifi en Tailscale uit, stem, start de vraag vanuit Presenter, stem daarna nog een keer en controleer dat de telling meeloopt. Een beschermde of tijdelijke previewlink hoort niet in het draaipakket voor de zaal.

- Pas op de geïsoleerde previewdatabase na de eerste Live-migratie ook `prisma/migrations/202612010001_saaf_presenter/migration.sql` en `prisma/migrations/202612040001_live_panels/migration.sql` toe. De lokale testdb en het lokale migratiescript gebruiken alle drie migraties. De bestaande dertien oefenvragen blijven beschikbaar. Gebruik **Imrans vijftig vragen importeren** en selecteer het private JSON-bestand. De vraagbank hoort niet in de publieke repository of in de Vercel-build.
- Stel in de hostingomgeving `LIVE_PRESENTER_SECRET` (minimaal 32 willekeurige tekens) en `LIVE_PRESENTER_ORIGIN` (het HTTPS-adres van de afspeellaptop onder `.ts.net`) in. De eigenaar downloadt **Regietoken** in het beheer. Het token bedient uitsluitend één event op `/api/live/<code>/presenter`. Publiceer het nooit. Het exporttoken van de filmketen blijft afzonderlijk.
- Laat `LIVE_PRIVATE_INTAKE` uit tot het gebruik formeel is afgestemd. Alleen met `LIVE_PRIVATE_INTAKE=1` én een goedgekeurde deelnemerstoelichting per event staan profiel en afgeschermde vragen open. De aparte, eigenarenexport dient uitsluitend de afgesproken verwerking. Publieke en filmexports bevatten uitsluitend openbare, onthulde aggregaten.
- Test de draaibank met `node --import tsx scripts/live/seed.ts test-presenter --presenter /pad/naar/private-vragenbank.json` en een lokale `LIVE_TEST_DATABASE_URL`. De QR blijft gelijk zolang het eventadres gelijk blijft. Zet voor de proef de afspeellaptop en beide operatorapparaten in de tailnet en test de daadwerkelijke login en herverbinding apart.
