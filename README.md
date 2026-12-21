# PDF Insight

PDF Insight tworzy podsumowanie dokumentu i wyodrębnia kluczowe punkty, kwoty, daty, osoby i organizacje. Wybierz PDF lub przeciągnij go na formularz, kliknij **Analizuj dokument**, a następnie przejrzyj wyniki, skopiuj lub pobierz JSON. Przed wysłaniem upewnij się, że możesz udostępnić dokument OpenAI.

[Adres demo na GitHub Pages](https://sumer6.github.io/pdf-insight/) · [GitHub Actions](https://github.com/Sumer6/pdf-insight/actions)

![Widok wyników dla fikcyjnej faktury w PDF Insight](docs/results.jpg)

![Formularz wyboru pliku i lokalna historia analiz](docs/history.jpg)

## Uruchomienie lokalne

Wymagany jest Node.js 24 z npm. W katalogu projektu wykonaj poniższe polecenia.

```sh
npm ci
node -e "require('node:fs').copyFileSync('.env.example', '.env', 1)"
```

W pliku `.env` ustaw klucz OpenAI i dodatni limit wywołań, jeśli chcesz korzystać z płatnej analizy. Pozostaw pusty adres API. Uruchom `npm run dev:api` i w drugim terminalu `npm run dev`. Otwórz adres wyświetlony przez Vite ze ścieżką `/pdf-insight/`. Vite kieruje zapytania do lokalnego backendu na porcie 3000.

| Zmienna | Znaczenie |
| --- | --- |
| `OPENAI_API_KEY` | Sekret serwera. Wprowadź go lokalnie lub w zmiennych Railway. |
| `OPENAI_MODEL` | Identyfikator modelu obsługującego PDF i Structured Outputs. Produkcja i testy używają `gpt-5.4-mini`. |
| `OPENAI_DAILY_CALLS` | Dzienna pula prób na proces. Wartość 0 wyłącza analizę. |
| `PORT` | Port backendu. Domyślnie 3000, na Railway przydzielany przez platformę. |
| `VITE_API_URL` | Publiczny adres serwera bez `/api`. Wartość jest widoczna w kodzie przeglądarki. |

## Architektura i wdrożenie

React, TypeScript i Vite tworzą statyczny frontend. PDF.js odczytuje strony i wykrywa strony bez warstwy tekstowej. Dopiero po kliknięciu przycisku analizy przeglądarka wysyła PDF do `POST /api/analyze`.

Serwer Express weryfikuje plik i metadane, a następnie przekazuje PDF do OpenAI Responses API z opcją `store: false`. Plik jest przetwarzany w pamięci i nie jest zapisywany na serwerze. Historia analiz (F-09) zapisuje w `localStorage` przeglądarki do 10 ostatnich wyników, bez plików PDF. Każdy wpis można usunąć lub wyczyścić całą historię. Zasady przetwarzania danych przez dostawcę API obowiązują niezależnie od ustawień aplikacji.

Structured Outputs określa pola odpowiedzi. Wspólny schemat Zod sprawdza m.in. wymagane pola, prawidłowość dat i liczebność punktów. Serwer odczytuje liczbę stron z PDF i weryfikuje kwoty oraz daty. Przeglądarka ponownie sprawdza JSON przed wyświetleniem. Dokumenty powyżej 30 stron serwer dzieli na równe części po najwyżej 10 stron (biblioteka `pdf-lib`, jedyna dodatkowa zależność do podziału PDF i wycinania stron skanu). Każda część przechodzi tę samą analizę i walidację co krótki dokument, a model widzi także obrazy stron. Części są analizowane równolegle. Serwer łączy kwoty ze wszystkich części (te same kwoty z różnych części to osobne pozycje), daty, podmioty i słowa kluczowe bez duplikatów, i przelicza numery stron na fizyczne. Jedno dodatkowe wywołanie AI tworzy wspólne podsumowanie i punkty z podsumowań części.

Backend na Railway korzysta z `npm start` i kontroli `GET /api/health`. W publicznej sieci Railway limit IP korzysta z [nagłówka X-Real-IP](https://docs.railway.com/networking/public-networking/specs-and-limits). Dozwolonym źródłem przeglądarki w produkcji jest `https://sumer6.github.io`. CORS nie zastępuje uwierzytelniania.

GitHub Actions uruchamia kontrole dla zmian na `develop` i `main` oraz pull requestów. Na `main` po weryfikacji dostępności API i CORS publikuje zawartość `dist` przez GitHub Pages. W ustawieniach Pages wybierz GitHub Actions jako źródło. Adres Railway można zmienić zmienną repozytorium `VITE_API_URL`.

## Kontrola jakości

Testy Vitest używają kontrolowanych odpowiedzi i nie wymagają klucza OpenAI. Komenda budowania obejmuje kontrolę typów.

```sh
npm run format:check
npm run lint
npm test
npm run build
```

## Limity i zabezpieczenia

### Odczyt skanów

PDF.js sprawdza plik i liczbę stron w przeglądarce, a tekst stron odczytuje serwer i na jego podstawie wykrywa strony bez warstwy tekstowej, np. skany. Model OpenAI otrzymuje cały plik PDF, łącznie z obrazami stron, i odczytuje skany bezpośrednio. Aplikacja nie używa osobnego OCR.

W pełnym dokumencie model opisywał kwoty ze skanu w podsumowaniu, ale pomijał je w tabeli kwot. Dlatego w dokumencie mieszanym do 30 stron (strony z tekstem i maksymalnie 5 stron bez warstwy tekstowej) serwer wycina strony skanu i wysyła je w osobnym wywołaniu, równolegle z główną analizą. Kwoty i daty z tych stron trafiają do wyniku z fizycznym numerem strony i oznaczeniem „Odczyt z obrazu”. Daty ze skanu nie występują w tekście PDF, więc kontrola dat oznacza je do sprawdzenia. Wywołanie zużywa jedną dodatkową próbę z dziennego limitu (dwie, jeśli pierwsza odpowiedź nie przejdzie walidacji) i startuje tylko wtedy, gdy w limicie zostaje jeszcze miejsce na ponowienie głównej analizy. Jeśli się nie uda, wynik pochodzi z głównej analizy. Organizacje i osoby pochodzą tylko z głównej analizy, bo skan powtarza je w innej formie (np. wielkimi literami lub z inicjałem). Na umowie testowej obie stawki z aneksu trafiły do tabeli w 6 z 6 analiz po poprawkach.

Wcześniejsza wersja uruchamiała Tesseract.js w przeglądarce. Pomiar na stronie skanu wykazał 8–20 s odczytu, co razem z analizą przekraczało cel 30 s, a przy limicie 8 s wynik OCR często przepadał. Dlatego OCR został wyłączony. Model może błędnie odczytać skan: warto sprawdzić daty, nazwy własne i kwoty na oryginale. Serwer przyjmuje wyłącznie sam plik PDF (`Content-Type: application/pdf`).

### Kontrola kwot

Model podaje oryginalny zapis liczby, walutę, kontekst i numer strony PDF. Serwer odczytuje liczby z typowymi separatorami tysięcy i części dziesiętnych. Porównuje wartość i walutę z tekstem strony. W tabeli z jedną walutą może rozpoznać ją na podstawie nagłówka. Pomija procenty. Pojedyncza rozbieżność nie powoduje ponownego wysłania dokumentu.

| Pole w JSON | Jak odczytać wynik |
| --- | --- |
| `amounts[].page` i `verifiedInText: true` | Na tej stronie znaleziono pasującą liczbę i oznaczenie waluty. Sprawdź kontekst, np. czy chodzi o cenę netto czy brutto. |
| `sourcePageMismatch: true` | Na stronie podanej przez AI brakowało liczby. Dokładnie jedna inna strona zawierała pasującą kwotę. Pole `page` wskazuje tę drugą stronę. |
| `verifiedInText: false` | Strona nie ma warstwy tekstowej. Kwotę odczytaną przez model z obrazu trzeba sprawdzić w oryginale. |
| `omittedAmounts` | Liczba pominiętych pozycji według stron wskazanych przez model. Obejmuje m.in. niejednoznaczne zapisy i pozycje ze stron zgłoszonych jako nieczytelne. |
| `unlistedAmounts` | Kwoty z walutą wymienione w podsumowaniu lub punktach, dla których model nie podał osobnej pozycji ze źródłem. Pozostają poza listą `amounts`. |

Kontrola nie potwierdza znaczenia kwoty ani kompletności listy. Mówi o tym też uwaga pod podsumowaniem w wynikach. Przy nietypowym układzie tabel lub niejednoznacznej walucie może pominąć poprawną wartość. Model może również błędnie odczytać skan lub pomylić nazwę produktu z organizacją.

### Kontrola dat

Serwer szuka każdej daty z wyniku w tekście całego PDF. Rozpoznaje zapisy 2026-04-01, 1.04.2026, 01/04/2026, „3 czerwca 2024 r.” (także „2024r.”), „5 May 2026” i „June 30, 2026”. Wyszukiwanie działa w czasie liniowym, więc długi ciąg liter w PDF nie blokuje serwera. Data znaleziona w tekście ma `verifiedInText: true`. Data, której tekst nie zawiera, zostaje na liście z `verifiedInText: false` i uwagą „Nie znaleziono w tekście PDF. Sprawdź w oryginale.” Tak oznaczone są daty z błędnym rokiem lub dniem, daty wyliczone przez model (np. „30 dni od podpisania”) i daty ze stron skanu. W PDF bez warstwy tekstowej oznaczone są wszystkie daty, tak jak wszystkie kwoty mają oznaczenie „Odczyt z obrazu”. Serwer czyta tekst każdej strony raz i używa go do wykrycia skanów oraz kontroli dat. W długim dokumencie robi to równolegle z analizą AI. Błąd odczytu zostawia daty bez oznaczenia, zamiast przerywać analizę.

Na 27 zapisanych wynikach (569 dat) kontrola oznaczyła 10 różnych błędów modelu, m.in. 2026-06-03 zamiast 3 czerwca 2024 r., 2026-04-12 zamiast 2026-10-12 i 2027-01-01 wybrany dla „I kwartał 2027 r.”. Nie oznaczyła żadnej daty, która występuje w tekście. Poza błędami oznaczone były poprawne daty dostępne tylko na stronach skanu, np. 2027-04-01 z aneksu umowy testowej.

### Diagnostyka czasu analizy

Backend wypisuje na standardowe wyjście jeden wpis JSON po zakończeniu przyjętego żądania. Pole `totalMs` obejmuje odbiór pliku i przetwarzanie na serwerze, `inspectMs` mierzy kontrolę PDF, a `attempts` zawiera czas i wynik każdej próby analizy. Pusta lista oznacza brak próby. Wpis nie zawiera nazwy ani treści dokumentu, odpowiedzi modelu czy klucza API.

Wyniki `invalid_json`, `invalid_schema` i `invalid_page` wskazują powód ewentualnego ponowienia. `sdk_timeout` oznacza przekroczenie czasu pojedynczego wywołania SDK, a `deadline` wyczerpanie wspólnego czasu na sprawdzenie pliku i analizę. Serwer ma na to 28 s, pojedyncze wywołanie SDK 25 s, a przeglądarka czeka na odpowiedź do 35 s. Czas widziany przez użytkownika obejmuje dodatkowo odczyt lokalny, komunikację i wyświetlenie wyniku.

### Ograniczenia plików i ruchu

Limit dokumentu to 100 stron. Dokument powyżej 30 stron zużywa jedno wywołanie AI na każde 10 stron i jedno na podsumowanie, a serwer sprawdza dzienny limit przed rozpoczęciem. Fikcyjna 35-stronicowa umowa została przeanalizowana lokalnie w 7–8 s. Część, której nie udało się przeanalizować (np. sama strona z podpisami), jest pomijana, a przy błędzie łączenia aplikacja używa podsumowania pierwszej części. Daty z różnych części są łączone tak samo jak w krótkim dokumencie. Kwoty z podsumowania łączonego są porównywane z listą potwierdzonych kwot, bo części nie przekazują kwot odrzuconych przy kontroli. Kwota odrzucona w części i wymieniona w podsumowaniu pojawi się więc także w `unlistedAmounts`, a w krótkim dokumencie tylko w `omittedAmounts`. Kontekst między częściami ogranicza się do ich podsumowań, więc zależności między odległymi stronami mogą zostać pominięte. Serwer łączy opisy tej samej daty w jedną pozycję, porządkuje daty chronologicznie i dodaje daty, które model podał w podsumowaniu lub punktach, ale pominął na liście, z opisem w postaci zdania, które je wymienia. Model może też wyliczyć datę z okresu (np. „30 dni od faktury”), mimo zakazu w instrukcji. Daty warto porównać z oryginałem.

| Ograniczenie | Zachowanie aplikacji |
| --- | --- |
| PDF do 10 MB (10 000 000 bajtów) | Przeglądarka i serwer sprawdzają rozmiar pliku. |
| 5 żądań na minutę z jednego adresu IP | Limit odnawia się na początku każdej minuty. Osoby ze wspólnym adresem IP korzystają z jednej puli. |
| 5 równoczesnych żądań analizy na proces serwera | Każde żądanie zajmuje miejsce od rozpoczęcia odbioru pliku do zamknięcia odpowiedzi. Kolejne żądania są odrzucane bez kolejki. Można je ponowić po zwolnieniu miejsca. |
| Dzienna liczba prób wywołania OpenAI | Zmienna `OPENAI_DAILY_CALLS` określa pulę wspólną dla wszystkich użytkowników procesu. Domyślna wartość `0` wyłącza analizę AI. |

Przekroczenie limitu rozmiaru pliku zwraca HTTP 413. Po wyczerpaniu dostępnych miejsc, limitu minutowego lub dziennego API zwraca HTTP 429 z informacją, kiedy ponowić próbę. Wyłączona analiza zwraca HTTP 503.

### Ochrona pamięci serwera

Serwer trzyma PDF w pamięci, odczytuje jego metadane i koduje plik w Base64 na potrzeby OpenAI. Kilka dużych plików przesłanych jednocześnie może więc zajmować znacznie więcej pamięci, niż wynosi ich łączny rozmiar. Limit pięciu aktywnych żądań ogranicza ten szczyt zużycia pamięci. To ustawienie początkowe, które wymaga weryfikacji pod obciążeniem na docelowym hostingu.

### Ochrona budżetu publicznego demo

Demo jest dostępne bez logowania, a za wywołania OpenAI płaci właściciel aplikacji. Limit minutowy ogranicza ruch z jednego adresu IP, ale wiele osób może korzystać z demo przez cały dzień. Dlatego `OPENAI_DAILY_CALLS` ogranicza łączną liczbę prób i zmniejsza ryzyko nieplanowanych kosztów przy dużym ruchu lub automatycznym wysyłaniu plików.

Przykładowo `OPENAI_DAILY_CALLS=50` pozwala na 50 prób dziennie. Każda próba zużywa jedno wywołanie, również gdy zakończy się błędem. Jeśli odpowiedź nie przejdzie walidacji JSON, aplikacja ponawia analizę raz, o ile pozostało wolne wywołanie, a pierwsza próba trwała najwyżej 13 s. Dłuższa próba nie zostawia czasu na ponowienie w limicie 28 s. Plik odrzucony przed analizą nie zużywa dziennej puli.

Licznik odnawia się o 00:00 UTC. Serwer przechowuje liczniki w pamięci, więc restart zeruje je, a każda dodatkowa instancja ma własną pulę. Koszt zależy od liczby tokenów wejściowych i wyjściowych. Sam limit prób nie gwarantuje maksymalnej kwoty wydatków.
