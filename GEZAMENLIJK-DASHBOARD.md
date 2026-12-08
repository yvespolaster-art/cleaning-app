# Gezamenlijk dashboard (kuis + koffie): koppeling met Cleaning Melding

Het gezamenlijke dashboard staat op Firebase Hosting van de Automaten app (`colastock-dadcc.web.app`).
Je logt er één keer in met je **Automaten-account**. De server van Cleaning Melding aanvaardt die login
ook en herkent je aan je e-mailadres (dat adres moet in Cleaning Melding toegelaten zijn en bevestigd).

## Kuisgegevens ophalen

`POST` naar de web-app van Cleaning Melding, met als body (tekst, geen preflight nodig):

```json
{ "fn": "kuisVoorBeheer", "args": ["<Firebase ID-token van colastock-dadcc>", "2026-12-07", "0438"] }
```

- `args[1]`: maandag van de week (`JJJJ-MM-DD`), leeg = deze week
- `args[2]`: sitecode (`1460` Heist, `0438` Aarschot), leeg = alle sites die je mag zien

Antwoord: `{ ok: true, data: { ik, superadmin, vanaf, tot, sites: [{code, naam}], open: [...], meldingen: [...], registraties: [...] | null, dashboardUrl } }`.
Elke melding heeft `site` (bv. "Duracell Aarschot"), `locatie`, `soort`, `probleem`, `opmerking`, `naam`, `status`, `tijd`.

Wie wat mag zien, controleert de server zelf. Een superadmin ziet alles. Een bedrijfsadmin ziet de sites van zijn bedrijf
en een gebruiker ziet alleen zijn eigen site.

## Link in de app

In Code.gs staat `GEDEELD_DASHBOARD_URL`. Vul daar de link van het gezamenlijke dashboard in (bv.
`https://colastock-dadcc.web.app/beheer/`) en implementeer een nieuwe versie. Daarna opent "Dashboard openen"
in Cleaning Melding meteen dat dashboard. Er is geen nieuwe APK nodig.
