# PDF Insight

## Limity i zabezpieczenia

### Odczyt skanów

PDF.js odczytuje tekst w przeglądarce. Przy pierwszej stronie bez tekstu aplikacja ładuje Tesseract.js, silnik WebAssembly i polski model językowy z własnego hostingu. OCR działa lokalnie i obejmuje wyłącznie strony bez tekstu. Może więc pominąć skan na stronie zawierającej np. tekstową stopkę.

Przeglądarka przeznacza na dodatkowy odczyt do 8 sekund na dokument i przesyła maksymalnie 128 000 bajtów danych OCR. Jeśli odczyt się nie powiedzie lub zabraknie czasu, nadal można przeanalizować pełny PDF. Po kliknięciu przycisku analizy serwer otrzymuje PDF i dostępne transkrypcje z numerami stron. Przekazuje je razem do OpenAI. Tekst OCR zwiększa liczbę tokenów wejściowych. Sama obsługa skanów nie wymaga dodatkowego wywołania AI.

Model ma porównać tekst OCR z obrazem strony, wyodrębnić fakty, uwzględnić chronologię zmian i sprawdzić zgodność podsumowania z danymi. OCR i model mogą popełnić ten sam błąd. Warto sprawdzić daty, nazwy własne i kwoty na oryginalnym skanie.

### Kontrola kwot

Model podaje oryginalny zapis liczby, walutę, kontekst i numer strony PDF. Serwer odczytuje liczby z typowymi separatorami tysięcy i części dziesiętnych. Porównuje wartość i walutę z tekstem strony. W tabeli z jedną walutą może rozpoznać ją na podstawie nagłówka. Pomija procenty. Pojedyncza rozbieżność nie powoduje ponownego wysłania dokumentu.

| Pole w JSON | Jak odczytać wynik |
| --- | --- |
| `amounts[].page` i `verifiedInText: true` | Na tej stronie znaleziono pasującą liczbę i oznaczenie waluty. Sprawdź kontekst, np. czy chodzi o cenę netto czy brutto. |
| `sourcePageMismatch: true` | Na stronie podanej przez AI brakowało liczby. Dokładnie jedna inna strona zawierała pasującą kwotę. Pole `page` wskazuje tę drugą stronę. |
| `verifiedInText: false` | Strona nie ma warstwy tekstowej. Kwotę odczytaną przez model z obrazu trzeba sprawdzić w oryginale. |
| `ocrMatch` | Dla kwoty ze skanu serwer sprawdza, czy odnalazł wartość i walutę w tekście OCR tej strony. Brak pola oznacza brak takiego porównania. |
| `omittedAmounts` | Liczba pominiętych pozycji według stron wskazanych przez model. Obejmuje m.in. niejednoznaczne zapisy i pozycje ze stron zgłoszonych jako nieczytelne. |
| `unlistedAmounts` | Kwoty z walutą wymienione w podsumowaniu lub punktach, dla których model nie podał osobnej pozycji ze źródłem. Pozostają poza listą `amounts`. |

Kontrola nie potwierdza znaczenia kwoty ani kompletności listy. Przy nietypowym układzie tabel lub niejednoznacznej walucie może pominąć poprawną wartość. Model może również błędnie odczytać skan lub pomylić nazwę produktu z organizacją.

### Diagnostyka czasu analizy

Backend wypisuje na standardowe wyjście jeden wpis JSON po zakończeniu przyjętego żądania. Pole `totalMs` obejmuje odbiór pliku i przetwarzanie na serwerze, `inspectMs` mierzy kontrolę PDF, a `attempts` zawiera czas i wynik każdej próby analizy. Pusta lista oznacza brak próby. Wpis nie zawiera nazwy ani treści dokumentu, odpowiedzi modelu czy klucza API.

Wyniki `invalid_json`, `invalid_schema` i `invalid_page` wskazują powód ewentualnego ponowienia. `sdk_timeout` oznacza przekroczenie czasu pojedynczego wywołania SDK, a `deadline` wyczerpanie wspólnego czasu na sprawdzenie pliku i analizę. Czas widziany przez użytkownika obejmuje dodatkowo odczyt lokalny, komunikację i wyświetlenie wyniku.

### Ograniczenia plików i ruchu

Aplikacja nie ogranicza liczby stron. Bardzo długie dokumenty mogą przekroczyć limit kontekstu modelu lub czas oczekiwania na odpowiedź.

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

Przykładowo `OPENAI_DAILY_CALLS=50` pozwala na 50 prób dziennie. Każda próba zużywa jedno wywołanie, również gdy zakończy się błędem. Jeśli odpowiedź nie przejdzie walidacji JSON, aplikacja ponawia analizę raz, o ile pozostało wolne wywołanie. Plik odrzucony przed analizą nie zużywa dziennej puli.

Licznik odnawia się o 00:00 UTC. Serwer przechowuje liczniki w pamięci, więc restart zeruje je, a każda dodatkowa instancja ma własną pulę. Koszt zależy od liczby tokenów wejściowych i wyjściowych. Sam limit prób nie gwarantuje maksymalnej kwoty wydatków.
