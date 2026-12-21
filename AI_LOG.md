# AI Log — PDF Insight

## Wykorzystane narzędzia

- ChatGPT — analiza wymagań i wybór architektury aplikacji.
- Codex — implementacja i testy w Vitest oraz Chrome. Do sprawdzenia analizy PDF użyłem kontrolowanych odpowiedzi i rzeczywistych wywołań OpenAI Responses API.
- Claude Code — końcowa weryfikacja: powtarzalność analizy na produkcji, porządkowanie konfiguracji i dokumentacji. Instrukcje dla agenta są w `CLAUDE.md`, a subagent do review w `.claude/agents/code-reviewer.md`.

## Kluczowe prompty

1. „rozpisz co trzeba zrobić i zaplanujmy pracę” — podział wymagań na funkcje obowiązkowe i dodatki.
2. „czy potrzebny jest OCR? AI tego nie przeczyta?” — porównanie odczytu aneksu przez model multimodalny z lokalnym testem Tesseract.js. OCR poprawnie rozpoznał stawki i daty, ale pomylił skrót formy prawnej jednej firmy.
3. „nie może tak być – przecież zadanie nie zostanie zaliczone” — reakcja na słaby wynik analizy testowej umowy. W kolejnych krokach dodano kontrolę kwot po stronie serwera, a następnie OCR połączony z nowym promptem.
4. „najpierw piszemy testy a potem daną funkcjonalność (TDD)” — odtworzenie błędów w testach przed zmianą kodu.
5. „sprawdźmy, czy analizowanie pliku PDF działa za każdym razem poprawnie” — pięć analiz tej samej umowy na produkcji zamiast jednej udanej próby. Wszystkie zwróciły HTTP 200 w 13–17 s, z tym samym typem, językiem i datą. Za każdym razem nowa stawka z aneksu trafiła do podsumowania, ale nie do tabeli kwot.

## Błędy AI i poprawki

Przy angielskiej ofercie z polskim aneksem model zwrócił angielskie podsumowanie i kod języka `pl`. Doprecyzowałem, że kod i opis mają odpowiadać językowi głównego dokumentu. Skuteczność tej zmiany wymaga weryfikacji.

Pierwsza integracja OCR przygotowana przez Codex przeszła testy jednostkowe, ale w Chrome silnik zawieszał się podczas inicjalizacji. Zmieniłem ładowanie polskiego modelu na lokalny adres pliku i dodałem test przekroczenia czasu. Przeglądarka może kontynuować analizę z oryginalnym PDF również przy awarii OCR.

Model pomylił separator tysięcy z dziesiętnym. Poprawny składniowo JSON zawierał błędną kwotę. Teraz model przepisuje liczbę i wskazuje stronę, a serwer sprawdza wartość i walutę w tekście PDF.

Przy błędnych numerach stron cennika ponowienie całej analizy skończyło się przekroczeniem czasu. Serwer szuka teraz jednoznacznego dopasowania na innej stronie i oznacza zmianę. Jeśli to się nie uda, pomija daną pozycję i zachowuje pozostałe wyniki.

Model opisał zmianę stawki z aneksu, lecz pominął ją w tabeli i uznał skan za nieczytelny. Dwa produkty trafiły do organizacji. Dodałem kontrolę kwot z opisu, klasyfikację nazw oraz OCR i zmieniłem kolejność generowania pól. W kolejnej analizie obie stawki zgadzały się z OCR, a produkty zniknęły z listy organizacji. Kontrola pominęła jedną inną pozycję, której nie udało się potwierdzić.

Review subagenta Claude Code wskazał trzy błędy, które przeszły wcześniejsze testy. Licznik zdań traktował skróty „ul.”, „dr.” i „Sp. z o.o.” jako koniec zdania, więc mógł odrzucić poprawne podsumowanie. Jedyne ponowienie po błędnej odpowiedzi nie mieściło się w 28 s, więc kończyło się timeoutem zamiast czytelnego błędu. Kwoty w dolarach i zapis „25,000” nie były rozpoznawane, przez co znikały z wyników. Każdy błąd odtworzyłem testem przed poprawką.

OCR w przeglądarce, przygotowany wcześniej przez Codex, miał limit 8 s. Pomiar wykazał 8–20 s odczytu jednej strony skanu, więc wynik OCR zwykle przepadał, a użytkownik i tak czekał. Wyłączyłem OCR. Model czyta skany bezpośrednio z PDF.

Pierwsza wersja podziału długich dokumentów, napisana przez Claude Code, przeszła testy, ale review subagenta wykazał, że jedna słaba część (np. ostatnia strona z podpisami) psuła analizę całego dokumentu, a ponowienia w częściach nie mieściły się w czasie. Poprawki: równe części, pomijanie nieudanej części, brak ponowień w częściach, zapasowe podsumowanie, limit 100 stron i rezerwacja wywołań z góry. Ponowny test fikcyjnej umowy 35 stron: HTTP 200 w 7,1 s.

Moja poprawka liczenia zdań (Claude Code) wprowadziła nowy błąd: „r.” po dacie łączyło dwa zdania, więc poprawne podsumowanie z 3 zdań liczyło się jako 2. Diagnostyka czasów pokazała ponowienia w 2 z 3 analiz i czas ok. 26 s. Test odtworzył błąd, a poprawka łączy fragmenty tylko po skrótach, które nie kończą zdania, lub gdy kolejny fragment zaczyna się małą literą. W kolejnych 3 analizach nie było ponowień.

Model opisywał stawkę z zeskanowanego aneksu w podsumowaniu, ale nie dodawał jej do tabeli kwot. Zmiana promptu nie pomogła w 3 próbach. Osobne wywołanie dla samej strony skanu odczytało obie stawki, więc serwer wykonuje je równolegle z główną analizą.

Review subagenta code-reviewer (Claude Code) zmian ze skanami nie znalazł blokerów, ale wykazał regresję w mojej poprawce liczenia zdań. Reguła „fragment zaczynający się cyfrą kontynuuje zdanie” odrzucała poprawne podsumowanie typu „… netto. 55 350 PLN netto to zaliczka. …”. Teraz zdanie jest kontynuowane tylko wtedy, gdy kolejny fragment zaczyna się małą literą, a „ok.” i „m.in.” są na liście skrótów. Review wskazał też, że wywołanie dla skanów mogło zabrać ostatnie dzienne wywołanie potrzebne do ponowienia głównej analizy (wynik 429 zamiast analizy) oraz że brakowało zabezpieczenia przy scalaniu wyników i odczycie stron. Do każdego przypadku najpierw powstał test, który nie przechodził. Po poprawkach wszystkie 17 zapisanych prawdziwych wyników modelu nadal przechodzi walidację.

Wynik z produkcji po wdrożeniu pokazał dwie usterki. Uzupełnienie ze skanu dodawało strony aneksu zapisane wielkimi literami i podpisy z inicjałami („KWADRAT SOFTWARE S.A.”, „A. Kowalczyk”) obok pełnych nazw; to był mój błąd w scalaniu, widoczny we wszystkich 6 zapisanych wynikach z uzupełnieniem. Model raz zakończył podsumowanie fragmentem JSON „},”. Oba przypadki odtworzyły testy przed poprawką; kolejna prawdziwa analiza zwróciła 2 organizacje i 9 osób bez duplikatów.
