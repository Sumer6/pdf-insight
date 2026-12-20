# AI Log — PDF Insight

## Wykorzystane narzędzia

- ChatGPT — analiza wymagań i wybór architektury aplikacji.
- Codex — implementacja i testy w Vitest oraz Chrome. Do sprawdzenia analizy PDF użyłem kontrolowanych odpowiedzi i rzeczywistych wywołań OpenAI Responses API.

## Kluczowe prompty

1. „rozpisz co trzeba zrobić i zaplanujmy pracę” — podział wymagań na funkcje obowiązkowe i dodatki.
2. „czy potrzebny jest OCR? AI tego nie przeczyta?” — porównanie odczytu aneksu przez model multimodalny z lokalnym testem Tesseract.js. OCR poprawnie rozpoznał stawki i daty, ale pomylił skrót formy prawnej jednej firmy.
3. „porównaj plan z briefem” — sprawdzenie, czy plan obejmuje wszystkie obowiązkowe funkcje i kryteria odbioru.
4. „najpierw piszemy testy a potem daną funkcjonalność (TDD)” — odtworzenie błędów w testach przed zmianą kodu.

## Błędy AI i poprawki

Przy angielskiej ofercie z polskim aneksem model zwrócił angielskie podsumowanie i kod języka `pl`. Doprecyzowałem, że kod i opis mają odpowiadać językowi głównego dokumentu. Skuteczność tej zmiany wymaga weryfikacji.

Pierwsza integracja OCR przygotowana przez Codex przeszła testy jednostkowe, ale w Chrome silnik zawieszał się podczas inicjalizacji. Zmieniłem ładowanie polskiego modelu na lokalny adres pliku i dodałem test przekroczenia czasu. Przeglądarka może kontynuować analizę z oryginalnym PDF również przy awarii OCR.

Model pomylił separator tysięcy z dziesiętnym. Poprawny składniowo JSON zawierał błędną kwotę. Teraz model przepisuje liczbę i wskazuje stronę, a serwer sprawdza wartość i walutę w tekście PDF.

Przy błędnych numerach stron cennika ponowienie całej analizy skończyło się przekroczeniem czasu. Serwer szuka teraz jednoznacznego dopasowania na innej stronie i oznacza zmianę. Jeśli to się nie uda, pomija daną pozycję i zachowuje pozostałe wyniki.

Model opisał zmianę stawki z aneksu, lecz pominął ją w tabeli i uznał skan za nieczytelny. Dwa produkty trafiły do organizacji. Dodałem kontrolę kwot z opisu, klasyfikację nazw oraz OCR i zmieniłem kolejność generowania pól. W kolejnej analizie obie stawki zgadzały się z OCR, a produkty zniknęły z listy organizacji. Kontrola pominęła jedną inną pozycję, której nie udało się potwierdzić.
