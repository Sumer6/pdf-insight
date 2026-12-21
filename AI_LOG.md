# AI Log — PDF Insight

## Wykorzystane narzędzia

- ChatGPT — analiza wymagań i wybór architektury aplikacji.
- Codex — implementacja i testy w Vitest oraz Chrome. Do sprawdzenia analizy PDF użyłem kontrolowanych odpowiedzi i rzeczywistych wywołań OpenAI Responses API.
- Claude Code — weryfikacja i rozwój końcowy: powtarzalność analizy na produkcji, długie dokumenty (F-08), lokalna historia (F-09), odczyt stron skanu, review subagentem i dokumentacja. Instrukcje dla agenta są w `CLAUDE.md`, a subagent do review w `.claude/agents/code-reviewer.md`.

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

Poprawka liczenia zdań przygotowana przez Claude Code dwukrotnie wprowadziła regresję: najpierw „r.” po dacie łączyło dwa zdania, potem fragment zaczynający się liczbą (np. „55 350 PLN to zaliczka.”) był doklejany do poprzedniego zdania. Pierwszą wykryła diagnostyka czasów (ponowienia, ok. 26 s), drugą review subagenta. Obie odtworzyły testy przed poprawką.

Model opisywał stawkę z zeskanowanego aneksu w podsumowaniu, ale nie dodawał jej do tabeli kwot; zmiana promptu nie pomogła w 3 próbach. Osobne wywołanie dla samych stron skanu odczytało obie stawki, więc serwer wykonuje je równolegle z główną analizą. Review wskazał, że to wywołanie mogło zabrać ostatnią próbę z limitu dziennego, a wynik z produkcji pokazał duplikaty stron umowy z aneksu („KWADRAT SOFTWARE S.A.”, „A. Kowalczyk”) i raz resztkę JSON „},” na końcu podsumowania. Wszystko poprawiono z testami; kolejna analiza: HTTP 200 w 17,9 s, bez duplikatów.

W jednej analizie produkcyjnej model podał tylko 10 z 27 dat (wynik 24/29), choć podsumowanie wymieniało brakujące. Serwer dopisuje teraz daty z podsumowania i punktów oraz łączy opisy tej samej daty; kolejna analiza: 29/29.

Kolejne review subagenta wykazało, że skracanie opisu dopisanej daty (Claude Code) mogło wyciąć z opisu samą datę, gdy stała dalej niż na 100. znaku zdania. Opis jest teraz wycinany wokół daty; dwa testy odtworzyły błąd przed poprawką.

Drugie review wskazało też drobniejsze usterki w kodzie Claude Code: usuwanie resztek JSON zabierało poprawny nawias zamykający, opis dopisanej daty mógł zaczynać się w połowie zdania po „ul.”, długie dokumenty nie łączyły dat z różnych części, a dopisane daty nie były w kolejności chronologicznej. Każdą poprawkę poprzedził test. Propozycję ujednolicenia „Tylko w opisie AI” w krótkich dokumentach wycofałem, bo łamała celową regułę chronioną istniejącym testem; różnicę w długich dokumentach opisałem w README.

Po wdrożeniu wynik produkcyjny znów nie miał kwot z aneksu. Lokalnie ten sam kod odczytał je w 2 z 2 analiz, a log Railway pokazał przyczynę: wywołanie dla strony skanu zwróciło odpowiedź niezgodną ze schematem i nie miało ponowienia. Dostało jedno ponowienie, które mieści się w czasie głównej analizy; test odtworzył ten przypadek przed zmianą.

Na koniec usunąłem pozostałości wycofanego OCR w przeglądarce: serwer przyjmuje już tylko sam plik PDF, bez żądania multipart z tekstem OCR, a znikło też porównanie kwot z OCR w wynikach (ok. 150 linii mniej). Najpierw test sprawdził, że stare żądanie dostaje HTTP 415; prawdziwa analiza umowy po zmianie: HTTP 200, 28/29.

W jednym wyniku produkcyjnym data aneksu miała zły rok (2027-03-20 zamiast 2026-03-20), choć podsumowanie podawało ją poprawnie; najpewniej był to błąd odczytu zeskanowanego aneksu. Daty, które pochodzą tylko z odczytu skanu, dostają teraz w opisie dopisek o odczycie z obrazu, tak jak kwoty. Test odtworzył ten przypadek przed zmianą.

Model kilka razy podał datę z błędnym rokiem lub dniem (np. 2026-06-03 zamiast 3 czerwca 2024 r.) albo wybrał dzień dla „I kwartał 2027 r.”, a aplikacja tego nie oznaczała, bo sprawdzała w tekście PDF tylko kwoty. Serwer sprawdza teraz także daty w tekście całego dokumentu i oznacza te, których tam nie ma; zastąpiło to wcześniejszy dopisek przy datach ze skanu. Testy najpierw nie przechodziły z powodu braku funkcji i pola. Na 27 zapisanych wynikach kontrola oznaczyła 10 różnych błędów modelu i żadnej daty obecnej w tekście.

Zaraz po wdrożeniu kontroli dat analiza w otwartej wcześniej karcie zakończyła się komunikatem „Otrzymano nieprawidłowy wynik analizy”. Railway uruchomił nowy backend przed odświeżeniem frontendu, a stary frontend odrzuca nieznane pole verifiedInText w datach. Claude Code sprawdził zgodność ze starą historią, ale nie ze starym frontendem. Wystarczyło odświeżyć stronę. Nowe pole w odpowiedzi trzeba najpierw dodać do frontendu, a dopiero potem do backendu.

Trzecie review subagenta znalazło błąd w kontroli dat napisanej przez Claude Code: wzorzec nazwy miesiąca bez kotwicy sprawdzał długi ciąg liter w czasie kwadratowym (10 000 liter w PDF blokowało serwer na ok. 9 s), a `\b` pomijało daty z doklejonym „r.” („12.03.2026r.”). Testy najpierw nie przechodziły (21,8 s zamiast poniżej 0,5 s); po poprawce milion znaków zajmuje ok. 0,1 s. Review wskazało też zbędny kod po OCR: odczyt tekstu stron w przeglądarce, parametr generatora, eksport używany tylko w testach i zapas limitu rozmiaru, a także utratę całej historii przez jeden niepoprawny wpis. Wszystko poprawiono z testami.
