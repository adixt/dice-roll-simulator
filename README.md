# Rzut Kością 3D — Wersja 5 (Skórki Stołu i Materiały PBR)

Symulator kości RPG z materiałami PBR i zróżnicowaną fizyką zderzeń. Domyślna pula to `1×K6 + 1×K12 + 1×K20`.

## Nowości względem v4

- Cztery skórki stołu (filc, dąb, kamień i lód) z własną teksturą, tarciem, odbiciem i brzmieniem uderzeń
- Pięć materiałów kości (akryl, metal, żywica, guma i obsydian) oraz tryb **Mix**. Metal jest ok. 3,6 razy cięższy od akrylu, a mocne uderzenia wywołują iskry i wstrząs kamery
- Kliknięcie kości ją pstryka, a **Wstrząśnij** lub klawisz `W` podrzuca całą pulę
- Telemetria pokazuje masę kości oraz ich odbicie i tarcie przy kontakcie ze stołem. Dla różnych materiałów pokazuje zakresy

## Funkcje

- Pula do 12 kości (`K4`, `K6`, `K8`, `K10`, `K12`, `K20`, `K%`). Lewy przycisk myszy dodaje kość, prawy ją odejmuje
- Szybkie presety `1×K20`, `1×K12`, `2×K6`, `K100` i `Zestaw RPG`
- Rzut przyciskiem, spacją lub przeciągnięciem
- Modyfikator dodatni lub ujemny, zwijana historia 10 rzutów oraz oznaczenia krytyka i pecha na K20
- K12 z płaskimi pięciokątnymi ściankami i K100 z regułą `00 + 0 = 100`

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
