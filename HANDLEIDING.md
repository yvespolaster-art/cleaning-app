# Cleaning app – handleiding

De app is volledig gratis:

- **Google Sheet + Apps Script** bewaart alle meldingen, QR-codes en gebruikers. Hier komt ook de webpagina die opent als iemand een QR-code scant.
- **GitHub** bouwt de APK automatisch en zet nieuwe versies online. De app biedt die zelf aan als update.

---

## Stap 1 – De Google Sheet klaarzetten (± 10 min, op de pc)

1. Ga naar **sheets.google.com** en maak een nieuwe, lege spreadsheet. Noem ze bijvoorbeeld *Cleaning Duracell*.
2. Kies in het menu **Extensies → Apps Script**.
3. Je ziet een bestand **Code.gs**. Wis alles wat erin staat en plak de volledige inhoud van `google-apps-script/Code.gs`.
4. Klik links op **+** naast *Bestanden*, kies **HTML** en noem het bestand exact **Scan**. Wis wat erin staat en plak de inhoud van `google-apps-script/Scan.html`.
5. Klik op **Opslaan** (diskette-icoon).
6. Kies bovenaan de functie **installeer** en klik op **Uitvoeren**. Google vraagt nu toestemming:
   - klik op *Machtigingen controleren* en kies je account;
   - klik op *Geavanceerd → Ga naar … (onveilig)* en daarna op *Toestaan*.

   Dit is normaal: het is je eigen script.
7. Klik rechtsboven op **Implementeren → Nieuwe implementatie**.
   - Klik op het tandwieltje en kies **Web-app**.
   - Bij *Uitvoeren als* kies je **Ik**.
   - Bij *Wie heeft toegang* kies je **Iedereen**. Dit is nodig zodat Duracell-medewerkers zonder login kunnen scannen.
   - Klik op **Implementeren** en kopieer de **web-app-link**. Die eindigt op `/exec`.
8. Ga terug naar de Sheet en vernieuw de pagina. Er staat nu een menu **Cleaning app**. Kies **Toon beheerderscode en link** en noteer de **beheerderscode**.

> ⚠️ Gebruik bij voorkeur een gewoon Gmail-account. Met een bedrijfsaccount van Duracell of Sodexo kan de optie "Iedereen" geblokkeerd zijn.

**Het script later aanpassen?** Ga naar *Implementeren → Implementaties beheren*, klik op het potloodje, kies *Versie: Nieuwe versie* en klik op *Implementeren*. De link blijft dezelfde, dus de QR-codes blijven werken.

---

## Stap 2 – GitHub (de app bouwen en updates)

### A. Als Claude het project voor je in GitHub zet
Dan zijn de geheime sleutels al ingesteld. Je moet enkel nog de web-app-link toevoegen, zie punt C.

### B. Zelf uploaden
1. Maak een gratis account op **github.com**.
2. Klik op **New repository**, noem het `cleaning-app` en kies **Public**. Dat is nodig zodat de app updates kan downloaden. Er staat geen geheime informatie in de code.
3. Upload alle bestanden uit deze map, **ook de verborgen map `.github`**.
4. Ga naar **Settings → Secrets and variables → Actions → New repository secret** en maak deze twee aan:
   - `KEYSTORE_BASE64`: de inhoud van het bestand `keystore_base64.txt`
   - `KEYSTORE_PASSWORD`: de inhoud van het bestand `wachtwoord.txt`

### C. De web-app-link instellen (beide gevallen)
Ga naar **Settings → Secrets and variables → Actions**, open het tabblad **Variables** en klik op **New repository variable**:
- Naam: `WEB_APP_URL`
- Waarde: de link uit stap 1 (eindigt op `/exec`)

Zo hoeft niemand de link in de app te typen.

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

## Updates
Bij elke nieuwe versie verschijnt bovenaan in de app de balk **"Nieuwe versie beschikbaar → Installeren"**. De eerste keer vraagt Android of de app andere apps mag installeren. Zet dat aan en tik dan opnieuw op **Installeren**.

## Goed om te weten
- De app kijkt **ongeveer elke 15 minuten** op de achtergrond of er nieuwe problemen zijn en geeft dan een melding.
- Wie scant, heeft **geen app en geen login** nodig. Het formulier opent gewoon in de browser.
- Opgeloste meldingen en complimenten vind je in het **Archief**, en je kan ze exporteren als PDF.
- Je kan alles ook rechtstreeks in de Google Sheet bekijken.
