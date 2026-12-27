# Rzut Kością 3D — Wersja 7 (Symulacja Ognia FireGrid 64×64)

Ogień rozprzestrzenia się po blacie, a kości mogą się nagrzewać i przenosić żar.

## Nowości względem v6

- **FireGrid 64×64** wykorzystuje `DataTexture` i obejmuje dyfuzja ciepła, adwekcja z wiatrem, spalanie paliwa, nieodwracalne zwęglanie (Dąb/Filc) i topnienie Lodu w kałuże
- **Renderowanie** obejmuje `onBeforeCompile` na blacie (żar w skali ciała doskonale czarnego + zwęglenie), 260 instancji płomieni FBM (`InstancedMesh`) wyginanych przez wiatr oraz 2 dynamiczne klastry światła `PointLight`
- Palące się kości roznoszą ogień, Metal rozgrzewa się do czerwoności, Obsydian krzesa iskry, Nat 20 wybucha ognistym kręgiem; w pasku **🔥 Pochodnia**, **☄️ Płonący rzut**, **🧹 Odnów stół** oraz łączone żywioły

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

## GitHub Pages

GitHub Actions sprawdza build w pull requestach do `main` i publikuje `dist/` po zmianach na `main`. Źródłem publikacji w **Settings → Pages** jest **GitHub Actions**. [Symulator na GitHub Pages](https://adixt.github.io/dice-roll-simulator/)

Dependabot co tydzień sprawdza wersje zależności npm i akcji GitHub. Jego pull requesty przechodzą ten sam build.
