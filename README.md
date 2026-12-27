# Rzut Kością 3D — Wersja 1 (MVP K6)

Pierwsza wersja MVP oparta o **Three.js**, **cannon-es** i **Web Audio API**.

## Funkcje
- Stół z proceduralną teksturą szmaragdowego filcu i drewnianą ramą
- Kości K6 (1–3 sztuki) z wklęsłymi oczkami (`bumpMap`)
- Fizyka ciał sztywnych (`cannon-es`), grawitacja `-28`, odbicia od ścian
- Rzut przyciskiem, klawiszem `Spacja` lub gestem przeciągnięcia (swipe)
- Odczyt wyniku przez kwaterniony i iloczyn skalarny wektorów normalnych
- Syntezowany dźwięk stuknięcia i historia ostatnich 8 rzutów

## Uruchomienie lokalne

Uruchom serwer z katalogu projektu.

```sh
python3 -m http.server 8000
```

Otwórz [localhost:8000](http://localhost:8000) w przeglądarce z obsługą WebGL. Aplikacja pobiera Three.js i cannon-es z CDN, więc przy ładowaniu strony potrzebuje połączenia z internetem.

## GitHub Pages

W ustawieniach repozytorium wybierz **Pages** i ustaw katalog główny gałęzi `main` jako źródło publikacji.
