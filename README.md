# Rzut Kością 3D — Wersja 8

Ogień rozprzestrzenia się po podwieszonym blacie, a kości mogą się nagrzewać, przenosić żar i wpadać w wypalone otwory.

## Nowości względem v7

- **Rapier3D (WASM)** obsługuje wypukłe kolidery wszystkich kości oraz siatkę trójkątów blatu. Kolider blatu odzwierciedla kratery i otwory, przebudowuje się najwyżej raz na 140 ms w trakcie symulacji i budzi kości. Cztery stalowe zaczepy podwieszone na linach są niezniszczalne.
- **FireGrid 64×64** symuluje dyfuzję ciepła z wiatrem, suszenie, pirolizę, izolację przez węgiel, utlenianie i ubytek grubości. Dąb i filc można wypalić na wylot, lód można przetopić, a kamień zachowuje grubość. Przy otworach efekt kominowy przyspiesza spalanie. Pod blatem widać światło, spadający żar i krople lodu.
- **Termowizja** przełącza shader blatu na paletę Ironbow. Panel pokazuje temperaturę maksymalną, udział otworów i liczbę utraconych kości.
- **Przepaść** pojawia się w wyniku i historii, gdy kości wypadną ze stołu w trakcie rzutu. Suma obejmuje pozostałe kości. Jeśli spadną wszystkie, historia pokazuje kreskę zamiast sumy. Kolejny rzut przywraca całą pulę.

## Sterowanie

- Pochodnia jest domyślnie włączona. Przeciągnij po blacie, aby go podpalić, lub przytrzymaj wskaźnik nad jednym miejscem, aby wypalić albo przetopić otwór. Przy wyłączonej Pochodni użyj `Shift` z lewym przyciskiem, aby podpalać.
- Przeciągnij prawym przyciskiem lub użyj `Alt` z lewym przyciskiem, aby obrócić kamerę i zajrzeć pod blat. Kółko myszy zmienia przybliżenie.
- **Płonący rzut** rozgrzewa kości przed kolejnym rzutem. **Odnów stół** uzupełnia blat, czyści żar, ślady zwęglenia i topnienia oraz schładza kości. Wiatr, deszcz i piasek można włączać niezależnie.
- Palące się kości roznoszą ogień, metal rozgrzewa się do czerwoności, obsydian krzesze iskry, a naturalna `20` na K20 zapala ognisty krąg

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
- `fire-grid.js`, `slab-geometry.js`, `arena.js` — termodynamika FireGrid 64×64, geometria blatu wspólna dla Three.js i Rapier3D oraz fizyka i kolizje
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
