# PDF Insight

## Limity i zabezpieczenia

Przeglądarka odczytuje tekst lokalnie. Po uruchomieniu analizy AI backend przekazuje do OpenAI cały PDF. Aplikacja nie ogranicza liczby stron. Bardzo długie dokumenty mogą przekroczyć limit kontekstu modelu lub czas oczekiwania na odpowiedź.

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
