# Cleaning app – handleiding

De app is volledig gratis:

- **Google Sheet + Apps Script** bewaart alle meldingen, QR-codes en gebruikers. Hier komt ook de webpagina die opent als iemand een QR-code scant.
- **GitHub** bouwt de APK automatisch en zet nieuwe versies online. De app biedt die zelf aan als update.

---

## Stap 1 – De Google Sheet (✅ al gedaan door Claude)

- De Sheet **Cleaning Duracell** staat in je Google Drive. Ze heeft de tabbladen *Meldingen*, *Locaties*, *Gebruikers* en *Instellingen*.
- Het script **Cleaning app** is gepubliceerd als web-app. Deze link zit al in de app ingebouwd:
  `https://script.google.com/macros/s/AKfycbzF0MFCIRiDOEi1-A5j4P00APBKe4PDUEojaTAy1AOC3NZdGHDCxAUrwdtL0qe_7P3QEg/exec`
- De **beheerderscode** vind je in de Sheet via het menu **Cleaning app → Toon beheerderscode en link**.

**Logo's op de scanpagina (bv. Duracell en Sodexo):** zet een link naar elk logo in het tabblad *Instellingen*, in cel B2 en cel B3.
- Een afbeelding in Google Drive kan ook. Zet het bestand dan op *Iedereen met de link* en plak de deellink.
- Gebruik enkel logo's die je mag gebruiken. Vraag ze eventueel aan je contactpersoon bij Duracell of Sodexo.

**Het script later aanpassen?** Plak de nieuwe `google-apps-script/Code.gs` in Apps Script en sla op. Ga dan naar *Implementeren → Implementaties beheren*, klik op het potloodje, kies *Versie: Nieuwe versie* en klik op *Implementeren*. De link blijft dezelfde. ⚠️ Controleer daarbij dat *Wie heeft toegang* op **Iedereen** blijft staan. Anders kan niemand nog inloggen of scannen.

## Stap 2 – GitHub (de app bouwen en updates)

### A. Als Claude het project voor je in GitHub zet
Dan zijn de geheime sleutels al ingesteld. Je moet enkel nog de web-app-link toevoegen, zie punt C.

### B. Zelf uploaden
1. Maak een gratis account op **github.com**.
2. Klik op **New repository**, noem het `cleaning-app` en kies **Private**. Updates lopen via Firebase App Distribution, dus de code hoeft niet openbaar te zijn.
3. Upload alle bestanden uit deze map, **ook de verborgen map `.github`**.
4. Ga naar **Settings → Secrets and variables → Actions → New repository secret** en maak deze twee aan:
   - `KEYSTORE_BASE64`: de inhoud van het bestand `keystore_base64.txt`
   - `KEYSTORE_PASSWORD`: de inhoud van het bestand `wachtwoord.txt`

### C. De web-app-link
De link zit al in de app ingebouwd. Je hoeft hier niets te doen.

### D. De APK bouwen
Ga naar het tabblad **Actions → APK bouwen en publiceren → Run workflow**. Na ongeveer 5 minuten staat de APK onder **Releases** (rechts op de hoofdpagina).

Daarna bouwt GitHub automatisch een nieuwe versie bij elke wijziging aan de code.

> 🔐 Bewaar `cleaning-release.jks` en `wachtwoord.txt` op een veilige plek. Raak je ze kwijt, dan kunnen bestaande installaties geen updates meer krijgen en moet iedereen de app opnieuw installeren.

---

## Stap 3 – Installeren op je gsm
1. Open op je gsm de GitHub-pagina van het project. Ga naar **Releases** en tik op het bestand `Cleaning-1.x.apk`.
2. Android vraagt of je apps uit deze bron mag installeren. Tik op **Toestaan** en daarna op **Installeren**.
3. Open de app, vink **Ik ben de beheerder** aan, vul je naam en de beheerderscode in en tik op **Inloggen als beheerder**.

## Stap 4 – Collega's toelaten
1. Je collega installeert de app op dezelfde manier, vult zijn naam in en tikt op **Toegang vragen**.
2. Jij gaat naar **Instellingen → Toegangsaanvragen** en tikt op **Toestaan**.
3. Daarna kan je collega alles zien en doen, net als jij.

Je kan iemand ook toelaten in de Sheet zelf: zet in het tabblad *Gebruikers* de status op `Actief`.

## Stap 5 – QR-codes maken
1. Ga in de app naar **QR-codes → QR-code toevoegen**.
2. Kies de ruimte en waar de code hangt en tik op **Opslaan & PDF**. De sticker staat dan in je map *Downloads*.
3. Met **Alle QR-codes downloaden (PDF)** krijg je alle stickers, 6 per A4-blad.

## Stap 6 – Overzichts-QR voor de kuisploeg
1. Ga in de app naar **QR** en tik op **Overzichts-QR voor de kuisploeg (PDF)**. Hang de sticker waar de kuisploeg langskomt (je mag hem ook op meerdere plaatsen hangen).
2. Wie scant, ziet zonder app of login **alle meldingen op één pagina**: open, vandaag opgelost (met naam en uur) en de complimenten van vandaag. De pagina vernieuwt elke minuut.
3. De eerste keer vul je bovenaan je naam in, die blijft bewaard op die gsm. Daarna tik je bij een melding op **Opgelost**. In de app en het dashboard zie je wie het opgelost heeft.
4. ⚠️ Plak hiervoor eerst de nieuwe `google-apps-script/Code.gs` in Apps Script en maak een nieuwe versie van de implementatie (zie Stap 1, *Het script later aanpassen?*).
5. Iedereen met de link kan de pagina openen. Hang de sticker dus enkel op plaatsen voor de kuisploeg. Telefoonnummers van melders staan er niet op.

## Stap 7 – NFC-tags (niet verplicht)
Naast of in plaats van een QR-sticker kan je een NFC-tag hangen. Wie zijn gsm ertegen houdt, opent dezelfde pagina.
1. Koop NFC-stickers van het type **NTAG213, NTAG215 of NTAG216**. Op metaal (dispenser, deur) heb je **anti-metaal-tags** nodig.
2. Ga in de app naar **QR**. Tik op een QR-code en dan op **Op NFC-tag zetten**, of tik op **Kuisploeg-pagina op NFC-tag zetten**.
3. Houd de tag tegen de achterkant van je gsm tot je "Op de NFC-tag gezet" ziet.
4. Vink **Tag vergrendelen** aan als niemand de link mag veranderen. Let op: dat kan je zelf ook nooit meer ongedaan maken.
5. Op Android opent de pagina vanzelf (NFC aan, gsm ontgrendeld). Op een iPhone (XS of nieuwer) tik je op de melding die verschijnt. Hang de QR-code er best bij voor wie NFC uit heeft.

## Directe pushmeldingen
- Bij elk nieuw probleem stuurt de Google Sheet via **Firebase** (project *Cleaning melding app*) meteen een melding naar iedereen met toegang. Bij een nieuwe toegangsaanvraag gebeurt dat ook.
- De app gebruikt de pakketnaam `be.cleaning.meldingen`. Staat een oudere app met die naam op je gsm, verwijder die dan eerst.
- Testen: voer in Apps Script de functie `testPush` uit.

## Meerdere bedrijven en uitnodigingen

Op het online dashboard staat (voor jou en voor een bedrijfsadmin) een tabblad **Bedrijven**.

1. **Eén keer na het bijwerken:** plak de nieuwe `Code.gs` in Apps Script, kies bovenaan de functie `startBedrijvenInstellen` en klik op **Uitvoeren**. Dan staan Duracell Heist (1460) en Aarschot (0438) erin. Maak daarna een **nieuwe versie** van de bestaande implementatie (Implementeren → Implementaties beheren → potlood → Nieuwe versie), zodat de link hetzelfde blijft.
2. **Nieuw bedrijf:** tabblad Bedrijven → naam invullen → *+ Bedrijf toevoegen* → sitecode (bv. uitbatingsnummer) en naam → *+ Site*.
3. **Uitnodigen:** *✉ Iemand uitnodigen* → rol en site kiezen → *Delen…* (WhatsApp, Gmail, sms). De link is 14 dagen geldig en werkt één keer. Vul je een e-mailadres in, dan werkt hij alleen voor dat adres.
4. **De uitgenodigde persoon** opent de link, maakt een account (of logt in), bevestigt zijn e-mail en is meteen actief. Daarna kan hij ook in de app inloggen met hetzelfde account.

Wie ziet wat:
- **Jij** (vaste beheerders bovenaan in Code.gs) ziet alles en beheert alle bedrijven.
- **Bedrijfsadmin** ziet alle sites van zijn bedrijf, maakt QR-codes voor die sites en nodigt gebruikers uit.
- **Gebruiker** met een site ziet alleen de meldingen, registraties en QR-codes van die site, en krijgt alleen pushmeldingen van die site.
- Gebruikers **zonder bedrijf** (iedereen van vroeger) zien nog alles. Geef ze in het tabblad Bedrijven een site.
- QR-codes van vóór deze versie horen bij Heist (1460). Een kuisploeg-overzicht per site vind je bij de site (*Link kopiëren*).

## Updates (Firebase App Distribution, gratis)
GitHub bouwt bij elke wijziging een nieuwe APK en zet die in **Firebase App Distribution** voor de groep `collegas`. De app haalt updates daar, dus de GitHub-repo mag privé zijn.

**Eenmalig instellen** (Firebase-console, project *cleaning-melding-app*):
1. Open **App Distribution** en klik op *Aan de slag*.
2. Ga naar **Testers & Groups** en maak een groep met alias `collegas`. Voeg daar de e-mailadressen van iedereen die de app gebruikt aan, het jouwe ook.
3. Zet in de **Google Cloud-console** onder *API's* de **Firebase App Testers API** aan.
4. Maak in de Google Cloud-console een **serviceaccount** aan (*IAM → Serviceaccounts*) met de rol **Firebase App Distribution Admin**. Maak er een JSON-sleutel van.
5. Op GitHub: ga naar *Settings → Secrets and variables → Actions → New repository secret* met de naam `FIREBASE_SERVICE_ACCOUNT` en plak de volledige inhoud van dat JSON-bestand.

**Voor de gebruikers:** de eerste keer verschijnt bovenaan de balk **"Zet automatische updates aan"**. Tik op *Aanzetten* en meld je aan met het Google-account waarop je de uitnodiging kreeg. Daarna verschijnt bij elke nieuwe versie **"Nieuwe versie beschikbaar → Installeren"**.
De eerste keer vraagt Android of de app andere apps mag installeren. Zet dat aan.

Een nieuwe versie tegenhouden kan nog steeds via `uitrollen.txt`. Een tegengehouden build gaat niet naar App Distribution.

## Privacy en automatisch opruimen
- De privacyverklaring staat op `…/exec?privacy=1` (Nederlands, Frans en Engels). De link staat onderaan elke QR-pagina, bij Registreren en Inloggen in de app, bij *Over de app* en op het dashboard. De tekst zit in `google-apps-script/bron/privacy.html`.
- **Eén keer aanzetten:** open de Google Sheet en kies **Cleaning app → Automatisch opruimen aanzetten (privacy)**. Geef de gevraagde toestemming. Daarna ruimt het script elke nacht rond 3 uur op:
  - naam, intern nr en telefoon bij een melding: gewist 3 maanden nadat de melding opgelost is (complimenten: 3 maanden na het tijdstip);
  - meldingen en complimenten: na 12 maanden weg;
  - registraties van de schoonmaakploeg: na 24 maanden weg;
  - logboek: na 6 maanden weg;
  - gebruikers die 12 maanden niet meer actief waren (geen beheerders): uit het tabblad Gebruikers.
- Wat weggaat, wordt eerst als **aantal per maand en per plaats** bijgeteld in het tabblad **Statistiek**, zonder namen.
- De termijnen staan bovenaan de opruimcode in `Code.gs` (`BEWAAR`). Pas ze daar én in de privacyverklaring aan.

## Goed om te weten
- De app kijkt **ongeveer elke 15 minuten** op de achtergrond of er nieuwe problemen zijn en geeft dan een melding.
- Wie scant, heeft **geen app en geen login** nodig. Het formulier opent gewoon in de browser.
- Opgeloste meldingen en complimenten vind je in het **Archief**, en je kan ze exporteren als PDF.
- Je kan alles ook rechtstreeks in de Google Sheet bekijken.
