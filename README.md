# Rzut Kością 3D — Wersja 7 (Symulacja Ognia FireGrid 64×64)

Ogień rozprzestrzenia się po blacie, a kości mogą się nagrzewać i przenosić żar.

## Nowości względem v6

- **FireGrid 64×64** symuluje rozchodzenie się ciepła, wpływ wiatru i spalanie paliwa. Dąb i filc się zwęglają, a lód topnieje. `DataTexture` przekazuje stan blatu do shadera
- Shader blatu pokazuje żar i ślady ognia. Wiatr wygina do 260 instancji płomieni, a dwa światła punktowe podążają za aktywnymi obszarami ognia
- Palące się kości roznoszą ogień, metal rozgrzewa się do czerwoności, obsydian krzesze iskry, a naturalna `20` na K20 zapala ognisty krąg

Pochodnia jest domyślnie włączona. Przeciągnij po stole, aby go podpalić, lub użyj `Shift` z przeciągnięciem przy wyłączonej Pochodni. Włącz **Płonący rzut**, aby rozgrzać kości przed kolejnym rzutem. **Odnów stół** czyści żar, zwęglenie, ślady topnienia i temperaturę kości. Wiatr, deszcz i piasek można włączać niezależnie.

## Funkcje

- Pula do 12 kości (`K4`, `K6`, `K8`, `K10`, `K12`, `K20`, `K%`). Lewy przycisk myszy dodaje kość, prawy ją odejmuje
- Szybkie presety `1×K20`, `1×K12`, `2×K6`, `K100`, `K6+K12+K20` i `Zestaw RPG`
- Rzut przyciskiem, spacją lub przeciągnięciem przy wyłączonej Pochodni, pstrykanie kości oraz wstrząs stołu przyciskiem lub klawiszem `W`
- Modyfikator dodatni lub ujemny, zwijana historia 10 rzutów oraz oznaczenia krytyka i pecha na K20
- K12 z płaskimi pięciokątnymi ściankami i K100 z regułą `00 + 0 = 100`

Domyślna pula to K6, K8, K12 i K20 w trybie **Mix**.

## Uruchomienie lokalne

Użyj wersji Node.js wskazanej w `.nvmrc` (`nvm use`) i uruchom polecenia w katalogu projektu.

```sh
npm ci
npm run dev
```

Otwórz [localhost:5173](http://localhost:5173) w przeglądarce z obsługą WebGL. `npm run build` zapisuje gotową stronę z zależnościami w `dist/`.

## Architektura

Kod aplikacji jest podzielony na moduły o pojedynczej odpowiedzialności w katalogu `src/`:

- `config.js` — stałe konfiguracyjne stołu, materiałów, skórek, profili ognia i presetów puli
- `dice-pool.js`, `dice.js`, `roll-result.js` — logika puli kości, geometria/odczyt ścianek oraz podsumowania i historia rzutów
- `fire-grid.js`, `arena.js` — symulacja ognia FireGrid 64×64 oraz fizyka cannon-es i kolizje
- `audio/sound-engine.js` — synteza Web Audio (dźwięki ambientowe i zderzenia)
- `render/` — konfiguracja sceny Three.js, tekstury PBR oraz efekty cząsteczkowe i płomienie
- `input/pointer-controller.js`, `ui/hud-controller.js`, `simulator.js`, `main.js` — obsługa gestów, paneli HUD oraz pętla główna

## Testy

`npm test` uruchamia testy jednostkowe i integracyjne. Można je uruchomić osobno poleceniami `npm run test:unit` i `npm run test:integration`. `npm run test:all` uruchamia kolejno wszystkie trzy zestawy testów (unit, integracyjne i E2E).

Testy E2E używają Chromium i sprawdzają build pod ścieżką `/dice-roll-simulator/`, taką jak na GitHub Pages.

```sh
npx playwright install --only-shell chromium
npm run test:e2e
```

Jeśli w Linuksie brakuje bibliotek systemowych Chromium, dodaj `--with-deps` do polecenia instalacji przeglądarki.

## GitHub Pages

GitHub Actions uruchamia wszystkie trzy grupy testów w pull requestach do `main` i po zmianach na `main`. Po przejściu testów na `main` publikuje sprawdzony build z `dist/`. W razie błędu E2E raport uruchomienia zawiera artefakt `playwright-results` ze śladem Playwright. [Symulator na GitHub Pages](https://adixt.github.io/dice-roll-simulator/)

Dependabot co tydzień sprawdza wersje zależności npm i akcji GitHub. Jego pull requesty przechodzą te same testy.
