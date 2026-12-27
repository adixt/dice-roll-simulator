# Rzut Kością 3D — Wersja 3 (K12 i K100)

Symulator z pełnym zestawem 7 kości RPG (`K4, K6, K8, K10, K12, K20, K%`). Domyślnie startuje z jedną kością K12.

## Funkcje
- Fizyka `cannon-es` z bryłami `Box` dla K6 i `ConvexPolyhedron` dla pozostałych kości
- Budowanie puli do 12 kości (LPM dodaje, PPM odejmuje)
- Szybkie presety `1×K20`, `1×K12`, `2×K6`, `K100` i `Zestaw RPG`
- Podkreślenia pod `6` i `9`, wykrywanie `KRYTYK!` (Nat 20) i `PECH!` (Nat 1)
- K12 z 12 płaskimi pięciokątnymi ściankami. Wartości na przeciwległych ściankach sumują się do 13
- K100 z pary `K%` i `K10` oznaczonej od `0` do `9`, z regułą `00 + 0 = 100`
- Rzut przyciskiem, spacją lub przeciągnięciem i historia ostatnich 8 rzutów

## Uruchomienie lokalne

Użyj wersji Node.js wskazanej w `.nvmrc` (`nvm use`) i uruchom polecenia w katalogu projektu.

```sh
npm ci
npm run dev
```

Otwórz [localhost:5173](http://localhost:5173) w przeglądarce z obsługą WebGL. `npm run build` zapisuje gotową stronę z zależnościami w `dist/`.

## GitHub Pages

GitHub Actions sprawdza build w pull requestach do `main` i publikuje `dist/` po zmianach na `main`. Źródłem publikacji w **Settings → Pages** jest **GitHub Actions**. [Symulator na GitHub Pages](https://adixt.github.io/dice-roll-simulator/)

Dependabot co tydzień sprawdza wersje zależności npm i akcji GitHub. Jego pull requesty przechodzą ten sam build.
