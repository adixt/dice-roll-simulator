# Rzut Kością 3D — Wersja 6 (Przełącznik Żywiołów)

Przełącznik w górnym pasku pozwala wybrać **Piasek**, **Deszcz**, **Ogień**, **Wiatr** albo **Brak**. Każdy żywioł można łączyć z dowolną skórką stołu i materiałem kości.

## Nowości względem v5

- **Piasek** – grząskie podłoże (`restitution × 0.15`, wysokie tłumienie przy blacie), fontanny piasku przy uderzeniach, stłumiony dźwięk
- **Deszcz** – mokry blat (`−55%` tarcia), 550 kropli (`LineSegments`), pierścienie wodne, mokry połysk PBR, szum deszczu
- **Ogień** – prądy konwekcyjne, migoczące `PointLight`, iskry `AdditiveBlending`, smugi żaru za kośćmi, pomruk ognia
- **Wiatr** – zmienne podmuchy boczne (mocniej działają na lekkie kości niż ciężki Metal), wygaszanie na blacie dla pewnego odczytu wyniku, smugi wiatru i modulowany świst

## Funkcje

- Pula do 12 kości (`K4`, `K6`, `K8`, `K10`, `K12`, `K20`, `K%`). Lewy przycisk myszy dodaje kość, prawy ją odejmuje
- Szybkie presety `1×K20`, `1×K12`, `2×K6`, `K100`, `K6+K12+K20` i `Zestaw RPG`
- Rzut przyciskiem, spacją lub przeciągnięciem, pstrykanie kości oraz wstrząs stołu przyciskiem lub klawiszem `W`
- Modyfikator dodatni lub ujemny, zwijana historia 10 rzutów oraz oznaczenia krytyka i pecha na K20
- K12 z płaskimi pięciokątnymi ściankami i K100 z regułą `00 + 0 = 100`

Domyślna pula to K6, K12 i K20 w trybie **Mix**. Telemetria uwzględnia wybrany żywioł i materiały kości.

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
