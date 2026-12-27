# Rzut Kością 3D — plan rozwoju po etapie 9

**Pierwszy cel to powtarzalny rzut, w którym kość reaguje na to, co gracz widzi pod nią.** Najpierw warto zsynchronizować zegary, naprawić utratę podparcia i udostępnić sterowanie na małych ekranach. Potem można wiarygodnie ocenić zmiany w przepływie ciepła, zachowaniu piasku i wyglądzie materiałów.

Punktem odniesienia jest wersja `149ed93`. Numery kolejnych etapów i progi odbioru są propozycją. P0 oznacza poprawki do wykonania w pierwszej kolejności, P1 rozwój głównych mechanizmów, a P2 rozszerzenia. Koszt względny uwzględnia zakres zmian w kodzie i trudność ich weryfikacji.

| Etap | Co zauważy gracz | Priorytet | Koszt | Zależność |
|---|---|---|---|---|
| 10 | Kości opadają po usunięciu piasku, a ten sam gest daje podobny efekt na różnych urządzeniach | P0 | średni | Można zacząć od razu |
| 11 | Rzut odpowiada kierunkowi gestu po obrocie kamery. Stół pozostaje dostępny na telefonie | P0 | mały–średni | Układ interfejsu można poprawiać równolegle z 10 |
| 12 | Metal, akryl, lód i mokre drewno nagrzewają się i stygną w różnym tempie | P1 | duży | Wspólny zegar i sceny kontrolne z 10 |
| 13 | Narożnik kości żłobi piasek, a osłabiony mostek blatu pęka pod obciążeniem | P1 | duży | Kontakty z 10 i stan materiałów z 12 |
| 14 | Zmoczenie, żar, pęknięcia i ślady nacisku są czytelne także z bliska | P1 | średni–duży | Kolor i płynność od 10, efekty materiałowe po 12–13 |
| 15 | Gracz może powtórzyć rzut i porównać wpływ jednego parametru | P2 | średni | Powtarzalne wejście z 10–11 |

## Co wykazały próby na etapie 9

W środowisku Node.js 26.13.1 przeszło 39 testów jednostkowych i 17 integracyjnych. Poniższe próby sprawdzają dodatkowo zależność wyników od czasu, rozdzielczości i układu ekranu. Wyniki opisują konkretną wersję i warunki uruchomienia.

### Wielkość komórki zmienia przebieg pożaru

Przy tych samych wymiarach stołu uruchomiłem samą klasę `FireGrid` z generatorem zwracającym stale `0.5`. Po `reset(skin)` wykonałem jedno `igniteWorld(0, 0, 1.3, 1)` i 200 kroków po 0,05 s, bez pogody, kości i odrywania wysp. Kolumny pokazują dwie osobne próby. Temperatura jest wskazaniem obecnego modelu. [Kod FireGrid](src/fire-grid.js)

| Siatka | Filc — powierzchnia otworów po 10 s | Dąb — maksymalna temperatura po 10 s |
|---|---:|---:|
| 32×32 | 30,5% | 22°C |
| 64×64 | 14,6% | 575°C |
| 128×128 | 8,4% | 833°C |

Przy 64×64 komórka ma około 0,203 × 0,138 jednostki świata. Algorytm dyfuzji uśrednia sąsiadów z podobnymi wagami w obu osiach i pomija długości komórek. Zmiana gęstości siatki zmienia też próbkowanie źródła ciepła. Do czasu rozdzielenia tych efektów ustawienie jakości grafiki powinno sterować wyłącznie renderowaniem.

### Długość klatki wpływa na ślad płonącej kości

W próbie z jedną płonącą akrylową K6 na dębie po sekundzie od startu **70 komórek** przekroczyło `temp > 0.1` przy 60 klatkach/s, a **76** przy 5 klatkach/s. W obu wariantach wykonano 60 kroków fizyki i 20 kroków ognia. Próba odtwarzała kolejność z pętli aplikacji, z `launchDice(0, -8, () => 0.5)`, `heat = 1` i stałym losowaniem `0.5` w FireGrid. Przy długiej klatce kilka kroków ognia korzysta z tej samej końcowej pozycji kości. [Pętla symulacji](src/simulator.js) · [Krok fizyki](src/arena.js)

### Uśpiona kość może zawisnąć po usunięciu piasku

Akrylowa K6 puszczona bez obrotu z pozycji `(-2, 1.5, 0.12)` na dąb z piaskiem zasnęła po ok. 2,97 s. Dwie sekundy po wyłączeniu piasku najniższy wierzchołek był nadal **0,186 jednostki nad blatem**. Po jawnym `wakeUp()` odległość spadła poniżej 0,001. W próbie fizyka pracowała w 60 Hz, a piasek w 20 Hz. Zmiana podparcia wymaga obudzenia kości także przy odpływie i osuwaniu piasku. [Obsługa środowiska](src/arena.js) · [Przepływ piasku](src/sand-grid.js)

### Koszt przebudowy blatu rośnie wraz z uszkodzeniami

Po 80 krokach po 0,05 s z `heatDemoRing()` na filcu geometria miała 12 928 trójkątów. W lokalnym pomiarze mediana wymuszonej przebudowy `syncSlab(true)` wynosiła około **69 ms** wobec **0,22 ms** dla całego blatu z 12 trójkątów. To pomiar CPU i WASM w Node.js, bez kości i renderowania. Dla każdej geometrii zmieniałem `surfaceVersion`, pomijałem trzy rozgrzewkowe wywołania i mierzyłem 20 kolejnych. Limit 140 ms ogranicza częstotliwość pracy, ale pojedyncza przebudowa nadal może zatrzymać kilka klatek. [Geometria](src/slab-geometry.js) · [Kolizje](src/arena.js)

### Interfejs zasłania sterowanie i środek stołu

W Chromium po załadowaniu domyślnej puli sprawdziłem prostokąty paneli i element pod środkiem każdego przycisku za pomocą `elementFromPoint`. Przy 360×640, 768×1024 i 844×390 górny pasek przechwytywał kliknięcia w środku każdego z czterech przycisków wyboru blatu. Przy 390×844 panele mieściły się jeden pod drugim, ale środek ekranu zajmował nagłówek panelu. Obecny test przy 390×844 sprawdza rozmieszczenie paneli i widoczność K100. [Style](src/styles.css) · [Scenariusze E2E](tests/e2e/simulator.spec.js)

## Etap 10 — czas symulacji, podparcie i płynność

1. **Jeden zegar.** Wydzielić z `animate()` krok symulacji 1/60 s. Co trzeci krok wymienić ciepło z kośćmi, przesunąć piasek i sprawdzić zmiany podparcia. Zachować kolejność także przy nadrabianiu klatek. Renderować ostatni kompletny stan. Po powrocie z nieaktywnej karty jawnie wznowić czas symulacji.
2. **Powtarzalne wejście.** Zapisywać ziarno losowania, wersję parametrów, stan początkowy i zdarzenia z numerem kroku. Oddzielić losowość rzutu i spalania od tekstur, dźwięku i cząstek. Próbki ruchu pochodni interpolować w czasie symulacji. Dziś zarówno ruch wskaźnika, jak i cykliczne `updateTorch()` odsłaniają piasek.
3. **Podparcie.** Przy utracie warstwy pod kością obudzić ją i ponownie sprawdzić kontakt. Wynik zamkniętego rzutu pozostawić w historii, a późniejszy upadek oznaczyć w bieżącym stanie stołu. Wykrywanie odciętych wysp uruchamiać po zmianie ciągłości blatu, niezależnie od terminu przebudowy kolidera.
4. **Przebudowy.** Najpierw zmierzyć osobno generowanie geometrii, zakładanie koliderów i renderowanie. Współdzielić dane geometrii dla tej samej wersji powierzchni. Sprawdzić tworzenie koliderów tylko dla materiałów obecnych w puli. Następnie przetestować aktualizowanie uszkodzonych fragmentów wraz z sąsiednimi krawędziami. Obecne pięć kopii blatu pozwala zachować osobne współczynniki kontaktu, więc każdą optymalizację porównać dla wszystkich materiałów i pogody.

**Odbiór.** Dla tego samego zapisu wejścia przy 5, 30, 60 i 120 klatkach/s porównać stan po tej samej liczbie kroków w tym samym środowisku. Wymagać zgodności wyników, liczby otworów i kolejności zdarzeń. W próbie K6 po usunięciu piasku szczelina ma spaść poniżej 0,01 w ciągu 2 s. W integracji uruchamiać również pełną pulę z rzeczywistym `SandGrid`. Obecna próba łączonej pogody w [testach areny](tests/integration/arena.test.js) korzysta z uproszczonego tłumienia.

## Etap 11 — sterowanie i wiarygodny odczyt rzutu

- **Widoczny stół.** Na niskich ekranach zwijać materiały i telemetrię w wysuwany panel. W stanie gry zachować pod ręką rzut, wynik, bieżące narzędzie i powrót kamery. Wyznaczać kadr z dostępnego prostokąta po odjęciu paneli. Dodać przycisk odejmowania kości dostępny dotykiem.
- **Gest w przestrzeni stołu.** Dziś przesunięcie w pikselach trafia wprost do osi X/Z. Rzut wyznaczać z przecięć promieni kamery z płaszczyzną blatu. Przy widoku bliskim poziomu ograniczyć wzmocnienie i pokazać strzałkę kierunku oraz siły. Dwa palce powinny przejmować kamerę i kończyć malowanie. Anulowanie gestu ma usuwać podgląd. [Gesty](src/input/pointer-controller.js)
- **Dostępność.** Spacja na przycisku powinna aktywować ten przycisk. Skróty rzutu i wstrząsu obsługiwać w kontekście sceny, z pominięciem powtórzeń klawisza. Dodać widoczny fokus, ogłaszanie końcowego wyniku i opcję ograniczenia drgań oraz błysków. [Obsługa HUD](src/ui/hud-controller.js)
- **Kość przechylona.** `readDie()` zawsze znajduje najwyższą ściankę albo wierzchołek K4. Sprawdzić różnicę między dwoma najlepszymi kandydatami i stabilność podparcia. Przy niejednoznaczności zaznaczyć kość i zaoferować ponowienie tylko jej rzutu z zachowaniem modyfikatora. [Odczyt kości](src/dice.js)

**Odbiór.** W Playwright sprawdzić kliknięcia i dotyk na wymienionych rozmiarach ekranu, także po zmianie orientacji. Po obrocie kamery o 90° i 180° kierunek startu na ekranie ma pokrywać się ze strzałką. Gest kamery nie może pozostawić śladu ognia ani dopisać rzutu. Objąć testem K4, K100, przypadek oparcia o bandę i utratę ostatniej kości.

## Etap 12 — bilans ciepła i przemiany materiałów

Obecnie skala HUD to `22 + 840 × temp`. Lód zaczyna tracić grubość przy `temp > 0.22`, co na tej skali odpowiada ponad 206°C. W osobnej próbie po 20 krokach po 0,05 s przy `groundTemp = 1`, `y = 0.5` i bez deszczu wszystkie pięć materiałów kości osiągnęło `heat = 0.9`, startując od zera. Różnią się zapłonem i wyglądem. Do kalibracji warto oznaczyć temperaturę w interfejsie jako umowną. [Profile](src/config.js) · [Nagrzewanie kości](src/dice-pool.js)

| Kolejność | Zmiana w modelu | Próba kontrolna |
|---|---|---|
| 12.1 | Określić jednostki długości, masy i czasu. Dla każdej warstwy podać gęstość, ciepło właściwe, przewodność i źródło parametrów. Rozdzielić temperaturę otoczenia i początkową temperaturę lodu. | Jednorodna płyta w równowadze zachowuje temperaturę. Znana dawka energii daje przewidywalną zmianę temperatury próbki. |
| 12.2 | Liczyć przepływ energii przez wspólną krawędź raz, z przeciwnymi znakami dla sąsiadów. Uwzględnić rozmiary komórek, grubość i warunki brzegowe. Dobierać podkroki do stabilności obliczeń. Dla pochodni określić moc i obszar działania. | Dla izolowanej płyty bez reakcji i źródeł proponowany dryf energii poniżej 1% w 60 s. Porównać rozchodzenie się ciepła w obu osiach w jednostkach świata. |
| 12.3 | Wymieniać ciepło między kością, piaskiem i blatem według kontaktu, różnicy temperatur i czasu. Oddzielić przewodzenie od ogrzewania przez płomień. | Spadek energii gorącej kości odpowiada przyrostowi energii podłoża w próbie bez strat. Kość nad otworem traci kontakt cieplny z blatem. |
| 12.4 | Dodać bilans masy wody z deszczu i topnienia, energię topnienia i parowania, odpływ do otworów oraz wysychanie po ustaniu opadów. | Dla lodu pod stałym ciśnieniem śledzić udział stopionej masy podczas przemiany. Zestawić wodę dostarczoną i stopioną z pozostałą, odparowaną i odprowadzoną. |
| 12.5 | Osobno liczyć paliwo, powstający węgiel, tlen i ciepło reakcji. Wpływ wiatru powiązać z transportem gorących gazów. Utrzymać szybką symulację powierzchniową z opcjonalną drugą warstwą w głębi blatu. | Powtórzyć próbę filcu dla 64² i 128² przy tej samej mocy i rozmiarze źródła. Początkowy cel to różnica udziału otworów do 2 punktów procentowych po 10 s oraz czasu pierwszego otworu do 10%. |

Najpierw zweryfikować przewodzenie na jednorodnej próbce, potem dołączać reakcje. Dla porównania z rzeczywistymi materiałami zapisać osobne dane kalibracyjne i sprawdzające, w tym wymiary, wilgotność i warunki początkowe. Podstawy modelu opisują [OpenStax o bilansie ciepła i przemianach fazowych](https://openstax.org/books/college-physics/pages/14-section-summary) i [podręcznik FiPy o doborze kroku dyfuzji](https://pages.nist.gov/fipy/en/4.0/_downloads/fipy.pdf).

## Etap 13 — kontakt, piasek i uszkodzenia

- **Rzut.** Skalibrować grawitację, odbicie, tarcie i opór obrotu na podstawie upadku K6 z dwóch wysokości oraz drogi hamowania na suchym i mokrym blacie. Dziś po 5,5 s działa dodatkowe tłumienie, a wiatr i unoszenie płomieni przestają wpływać na rzut. Rejestrować, jak często to wspomaganie decyduje o wyniku. Zachować szybki profil gry i dodać profil do porównań z pomiarami.
- **Piasek.** Najniższy wierzchołek określa zagłębienie, ale nacisk trafia do komórki pod środkiem kości. Rozłożyć go na rzeczywisty obszar styku i przykładać siły poza środkiem masy. Zsyp uzależnić od lokalnej wilgotności i zagęszczenia. Przepływ pomiędzy siatkami ważyć powierzchnią pokrycia. [Model piasku](src/sand-grid.js)
- **Pękanie.** Obecna reguła sprawdza metal, prędkość pionową i osłabienie pojedynczej komórki. Uwzględnić kąt uderzenia, pole kontaktu, grubość oraz gradient temperatury przy schłodzeniu kamienia. Przed BFS osłabiać połączenia przeciążonych komórek. Zachować BFS do wykrywania utraty łączności z zaczepami. [Spójność blatu](src/slab-topology.js)
- **Odłamki.** Przenieść temperaturę, wilgotność, ślady spalania i część pędu na odrywany fragment. Sprawdzić zderzenia z krawędzią otworu i innymi fragmentami. Obecna maska kolizji wysp dopuszcza kontakt z kośćmi.

**Odbiór.** Dla rzutów kontrolnych na całym, poziomym blacie zapisywać rozkład ścianek, odsetek przechylonych kości i czas osiadania. Porównać te miary przed zmianą tłumienia i po niej, używając tego samego zestawu pozycji, orientacji i prędkości startowych.

Porównać dwie K6 o różnej masie, a następnie tę samą K6 uderzającą płasko i narożnikiem. Osobno mierzyć zagłębienie, objętość wału i ubytek przez otwór. Dla mostka blatu zmieniać tylko szerokość albo obciążenie. Dla kamienia porównać powolne i gwałtowne chłodzenie z tej samej temperatury początkowej. Próbę K12 i K20 pozostawić jako demonstrację, bo zmienia jednocześnie geometrię i materiał.

## Etap 14 — grafika, która pokazuje stan symulacji

| Obszar | Co poprawić | Jak ocenić |
|---|---|---|
| Kolor i światło | Sprawdzić oznaczenie sRGB dla kolorowych tekstur z Canvas. Mapy wysokości i dane symulacji pozostawić liniowe. Dostroić ekspozycję po tej zmianie. [Tekstury projektu](src/render/textures.js) · [Zarządzanie kolorem w Three.js](https://threejs.org/manual/pages/color-management.html) | Ten sam kadr z HDR i bez HDR, z czytelnymi cyframi 6 i 9 oraz oczkami K6 obok żaru. |
| Geometria i materiały | Dodać niewielkie fazowania kości, lokalne mapy normalnych i chropowatości drewna, filcu oraz lodu. Powiązać połysk z wilgotnością komórek. Wygładzić widoczne schodki kraterów z zachowaniem obrysu otworów. | Ujęcie pod małym kątem pokazuje styk z podłożem, wał piasku i głębokość krateru. Widoczna krawędź odpowiada kolizji. |
| Ogień i opady | Wyginać płomienie w kierunku wiatru w świecie przed rzutowaniem. Wiązać dym ze spalaniem, parę z parowaniem, a rozpryski z wysokością piasku lub wody. [Efekty](src/render/effects.js) | Po obrocie kamery dym i płomień odchylają się ku tej samej krawędzi stołu. Krople przelatują przez otwór bez kręgów na pustej przestrzeni. |
| Termowizja | Zachować podgląd blatu pod piaskiem i nazwać go przekrojem. Dodać widok powierzchni z temperaturą kości i piasku, legendę Ironbow oraz odczyt pod kursorem. | Wartość ze wskazanej komórki zgadza się z legendą i odczytem w obu widokach. |
| Płynność | Mierzyć osobno koszt cieni, przezroczystości żywicy, rozbłysku i cząstek. Zmniejszać kolejno rozdzielczość efektów, liczbę cząstek oraz rozmiar map cieni. [Scena](src/render/scene-setup.js) | Na ustalonym sprzęcie po rozgrzewce zmierzyć 95. percentyl czasu klatki oraz najdłuższe przycięcie. Cele wstępne to 16,7 ms na komputerze i 33,3 ms na telefonie dla 95. percentyla. |

Do regresji wizualnej zapisać stałe kadry z góry, tuż nad blatem i od spodu. Każdorazowo ustalić kamerę, czas, rozmiar okna, ziarno i profil jakości. Do pomiaru obciążenia użyć 12 kości, pierścienia na filcu, piasku i deszczu. Wyniki z programowego WebGL w CI raportować osobno od urządzeń z GPU.

## Etap 15 — powtórki i eksperymenty gracza

Pierwszy eksperyment powinien pozwalać zrzucić tę samą K6 z tej samej wysokości na suchy i mokry piasek. Gracz zatrzymuje czas na kontakcie, przesuwa symulację o krok i porównuje głębokość śladu oraz czas spoczynku. Kolejne scenariusze to ogrzewanie lodu, chłodzenie kamienia i zerwanie mostka. Każdy zmienia jeden parametr oraz podaje jednostkę pomiaru.

**Odbiór.** Powtórka przywraca także stan uszkodzeń, piasku i pogody. Nie dopisuje kolejnego wyniku do historii. Zmiana jakości obrazu albo wyciszenie dźwięku zachowują przebieg eksperymentu.

## Jak podzielić pierwsze prace

1. **Pierwsza zmiana** — dodać regresję zawieszonej K6, poprawić budzenie i sprawdzić reset podczas odpływu piasku.
2. **Druga zmiana** — poprawić położenie paneli, testować faktyczne kliknięcia i obsłużyć gest po obrocie kamery.
3. **Trzecia zmiana** — wydzielić wspólny zegar, zapisać odtwarzalne próby rzutu i pożaru, zmierzyć koszt przebudów przed optymalizacją.
4. **Dalszy podział** — po ustaleniu pomiarów równolegle rozwijać bilans ciepła z etapu 12 i kolor oraz profilowanie z etapu 14. Uzależnić rozbudowę pękania od zweryfikowanego modelu temperatury i nacisku.
