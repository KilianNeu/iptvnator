# IPTVnator Server

1. `access_token` setzen (mindestens 8 Zeichen) und die App starten.
2. In IPTVnator unter **Einstellungen → Verbindung** `http://<Home-Assistant-IP>:4333`
   und den Zugangscode eintragen.

Port 4333 ist nur für das Heimnetz gedacht. Nicht nach außen freigeben: Der
Server speichert die Zugangsdaten der Playlist.

## Trailer

Der Server sucht zu jedem geöffneten Titel einen Trailer: zuerst deutsche bei TMDB
(mit `tmdb_key`) und KinoCheck, sonst den des Anbieters oder einen englischen.
Videos, die YouTube gelöscht hat, lässt er weg.

## Bewertungen

Der Server merkt sich MDBList-Bewertungen für alle Geräte. Den Schlüssel
übernimmt er vom ersten Gerät, das einen gültigen mitschickt. Im Hintergrund
fragt er die Titel der Playlist ab und lässt vom Tageslimit 300 Anfragen übrig.

## Kinderprofil

Mit einem TMDB-Schlüssel (`tmdb_key`, kostenlos auf themoviedb.org unter
Einstellungen → API) fragt der Server zu jedem Titel die deutsche FSK-Freigabe
ab. Ein Kinderprofil zeigt dann aus allen Gruppen die Titel bis `kids_max_fsk`.
Höher eingestufte Titel zeigt es nie, auch nicht in Kindergruppen.

Titel ohne bekannte Freigabe, Sender und alles ohne TMDB-Schlüssel richten sich
nach der Gruppe: Gezeigt wird, was eindeutig für Kinder ist (Kinder, Kids,
Zeichentrick, Cartoon, KiKA und ähnliche). Weitere Gruppen lassen sich mit
`kids_groups` freigeben: je Eintrag ein Teil des Gruppennamens, zum Beispiel
`DE | FAMILIE`. Danach die App neu starten.

## Bewertungen

Den MDBList-Schlüssel (`mdblist_key`, kostenlos auf mdblist.com unter
Preferences → API Access) hier eintragen. Er gilt dann für alle verbundenen
Geräte und muss am Fernseher nicht eingegeben werden.
