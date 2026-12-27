# Rzut Kością 3D — Wersja 2 (Zestaw RPG)

Rozbudowa MVP o pełny zestaw 7 kości RPG (`K4, K6, K8, K10, K12, K20, K%`).

## Funkcje
- Fizyka `cannon-es` z bryłami `Box` dla K6 i `ConvexPolyhedron` dla pozostałych kości
- Budowanie puli do 12 kości (LPM dodaje, PPM odejmuje)
- Szybkie presety `1×K20`, `2×K6`, `K100` i `Zestaw RPG`
- Podkreślenia pod `6` i `9`, wykrywanie `KRYTYK!` (Nat 20) i `PECH!` (Nat 1)
- K100 z pary `K%` i `K10` oznaczonej od `1` do `10`
- Rzut przyciskiem, spacją lub przeciągnięciem i historia ostatnich 8 rzutów

## Uruchomienie lokalne

Uruchom serwer z katalogu projektu.

```sh
python3 -m http.server 8000
```

Otwórz [localhost:8000](http://localhost:8000) w przeglądarce z obsługą WebGL. Aplikacja pobiera Three.js i cannon-es z CDN, więc przy ładowaniu strony potrzebuje połączenia z internetem.

## GitHub Pages

W ustawieniach repozytorium wybierz **Pages** i ustaw katalog główny gałęzi `main` jako źródło publikacji.
