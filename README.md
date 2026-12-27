# Rzut Kością 3D — Wersja 4 (modyfikator i historia)

Symulator z pełnym zestawem 7 kości RPG (`K4, K6, K8, K10, K12, K20, K%`).

## Zmiany względem v3

- Start z pulą `1×K20 + 1×K12`
- Modyfikator `+` lub `−` ustawiany przed rzutem i uwzględniany w wyniku oraz w historii, również dla K100
- Zwijany panel z historią ostatnich 10 rzutów
- Poprawione rozmieszczenie oznaczeń przy wierzchołkach K4

## Funkcje

- Pula do 12 kości. Lewy przycisk myszy dodaje kość, prawy ją odejmuje
- Szybkie presety `1×K20`, `1×K12`, `2×K6`, `K100` i `Zestaw RPG`
- Rzut przyciskiem, spacją lub przeciągnięciem
- Fizyka `cannon-es` z zamkniętą areną oraz oznaczenia krytyka dla naturalnej `20` i pecha dla naturalnej `1` na K20
- K12 z 12 płaskimi pięciokątnymi ściankami. Wartości na przeciwległych ściankach sumują się do 13
- K100 z pary `K%` i `K10` oznaczonej od `0` do `9`, z regułą `00 + 0 = 100`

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
