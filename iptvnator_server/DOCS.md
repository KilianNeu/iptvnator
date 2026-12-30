# IPTVnator Server

1. `access_token` setzen (mindestens 8 Zeichen) und die App starten.
2. In IPTVnator unter **Einstellungen → Verbindung** `http://<Home-Assistant-IP>:4333`
   und den Zugangscode eintragen.

Port 4333 ist nur für das Heimnetz gedacht. Nicht nach außen freigeben: Der
Server speichert die Zugangsdaten der Playlist.

## Bewertungen

Der Server merkt sich MDBList-Bewertungen für alle Geräte. Den Schlüssel
übernimmt er vom ersten Gerät, das einen gültigen mitschickt. Im Hintergrund
fragt er die Titel der Playlist ab und lässt vom Tageslimit 300 Anfragen übrig.

## Kinderprofil

In einem Kinderprofil zeigt die App nur Gruppen, deren Name eindeutig für Kinder
ist (Kinder, Kids, Zeichentrick, Cartoon, KiKA und ähnliche). Weitere Gruppen
lassen sich mit `kids_groups` freigeben: je Eintrag ein Teil des Gruppennamens,
zum Beispiel `DE | FAMILIE`. Danach die App neu starten.
