# Anleitung: IPTVnator auf Fire TV und Android-Handy

Kurzanleitung für diesen Fork. Technische Einzelheiten stehen in der
[README](README.md) (englisch).

## Was liegt wo?

| Teil                      | Zweig                                                              | Ordner               |
| ------------------------- | ------------------------------------------------------------------ | -------------------- |
| App für Fire TV und Handy | `firetv-build`                                                     | `tv-shell/`          |
| Oberfläche in der App     | `firetv-build`                                                     | `apps/web/`, `libs/` |
| Server für Home Assistant | [`ha-addon`](https://github.com/KilianNeu/iptvnator/tree/ha-addon) | `iptvnator_server/`  |

Fertige Dateien liegen unter
[Releases](https://github.com/KilianNeu/iptvnator/releases):

- `iptvnator-tv-shell-….apk`: Fire TV und Android TV
- `iptvnator-android-phone-….apk`: Android-Handy (64 Bit)

## 1. Server in Home Assistant

Der Server hält Quellen, Favoriten und Verlauf auf allen Geräten gleich und
speichert Bewertungen. Ohne ihn läuft die App auch, aber jedes Gerät für sich.

1. Im App-Store von Home Assistant dieses Repository hinzufügen:
   `https://github.com/KilianNeu/iptvnator#ha-addon`
2. **IPTVnator Server** installieren.
3. In der Konfiguration ausfüllen und die App danach starten:

| Feld           | Bedeutung                                                             |
| -------------- | --------------------------------------------------------------------- |
| `access_token` | Zugangscode, selbst gewählt, mindestens 8 Zeichen                     |
| `mdblist_key`  | optional, für Bewertungen (kostenlos auf mdblist.com)                 |
| `tmdb_key`     | optional, für FSK und deutsche Trailer (kostenlos auf themoviedb.org) |
| `kids_max_fsk` | höchste Freigabe im Kinderprofil (0, 6, 12 oder 16)                   |
| `kids_groups`  | weitere Gruppen, die Kinder sehen dürfen                              |

**Wichtig:** Port 4333 nur im Heimnetz nutzen und nicht im Router freigeben. Der
Server speichert die Zugangsdaten der Quellen.

## 2. App auf dem Fire TV

1. Auf dem Stick die App **Downloader** installieren und ihr in den
   Entwickleroptionen erlauben, unbekannte Apps zu installieren.
2. Den Link zur `iptvnator-tv-shell-….apk` aus dem neuesten Release eingeben.
3. Installieren und öffnen.

Mit eingeschaltetem ADB-Debugging geht es auch vom PC:

```sh
adb connect <IP-des-Sticks>
adb install -r iptvnator-tv-shell-….apk
```

## 3. App auf dem Handy

1. Den Link zur `iptvnator-android-phone-….apk` am Handy öffnen.
2. Dem Browser die Installation aus unbekannter Quelle erlauben.
3. Installieren und öffnen.

Die Handy-Version ist noch neu und wenig erprobt.

## 4. Mit dem Server verbinden

1. **Einstellungen → Konnektivität → Server hinzufügen**
2. Adresse: `http://<IP-von-Home-Assistant>:4333`
3. Zugangscode aus Schritt 1 eintragen und **Verbinden** wählen.
4. Einmalig auf dem ersten Gerät: **Lokale Quellen importieren**.

## 5. Bedienung

- **OK** im Film zeigt die Bedienleiste, Pause ist dort schon ausgewählt.
- **Aussehen:** Einstellungen → Darstellung → _Looks_ (Kinosaal, Wohnzimmer,
  Nachtruhe).
- **Filter** in Filmen und Serien: Jahr von/bis, Genre, Mindestbewertung.
- **Trailer** öffnen sich in der YouTube-App, wenn sie installiert ist.
- **Kinderprofil:** zeigt nur Titel bis zur eingestellten Freigabe. Titel ohne
  bekannte Freigabe erscheinen nur, wenn ihre Gruppe eindeutig für Kinder ist.

## 6. Aktualisieren

- **App:** neue APK über die alte installieren. Die Einstellungen bleiben
  erhalten, solange beide aus den Releases dieses Forks stammen.
- **Server:** in Home Assistant auf der Seite der App auf **Aktualisieren**.

## 7. Selbst ändern und bauen

1. Änderung auf den Zweig `firetv-build` pushen. Ändert sich etwas unter
   `tv-shell/`, startet der Bau von selbst. Sonst unter **Actions → Build TV
   shell APK → Run workflow** starten und `create_release` ankreuzen.
2. Nach etwa zehn Minuten liegt das Ergebnis unter Releases.

Schlägt nur der letzte Schritt fehl (Release anlegen), reicht oft
**Re-run failed jobs**.

## 8. Wenn etwas nicht geht

| Meldung                                | Bedeutung                                            | Was tun                                                              |
| -------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------- |
| Server nicht erreichbar                | Handy oder Stick erreicht Home Assistant nicht       | Heimnetz prüfen, App in Home Assistant gestartet?                    |
| Zugriffstoken abgelehnt                | Zugangscode falsch                                   | Code in der Konfiguration des Servers nachsehen                      |
| Quelle nicht erreichbar                | Der Anbieter antwortet nicht oder lehnt ab           | Später erneut versuchen, beim Anbieter nachfragen                    |
| Katalog überschreitet das Serverlimit  | Antwort größer als die 64 MB, die der Server annimmt | Quelle mit kleinerer Liste verwenden                                 |
| Player kann den Stream nicht abspielen | Grund steht darunter                                 | **Mit VLC öffnen** hilft bei Formatproblemen, nicht bei HTTP-Fehlern |

## Rechtliches

IPTVnator ist nur ein Player und enthält keine Sender oder Filme. Verwende
Quellen, für die du die Rechte hast oder die offiziell frei angeboten werden.
