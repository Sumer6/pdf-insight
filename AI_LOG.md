# AI Log — PDF Insight

## Wykorzystane narzędzia

- ChatGPT — analiza wymagań i wybór architektury aplikacji.
- Codex — weryfikacja wymagań, odczyt PDF.js, walidacja Zod, integracja Responses API oraz testy w Vitest i Chrome. Żądania do OpenAI przechwycono lokalnie na potrzeby testów SDK.

## Kluczowe prompty

1. „rozpisz co trzeba zrobić i zaplanujmy pracę” — podział wymagań na funkcje obowiązkowe i dodatki.
2. „czy potrzebny jest OCR? AI tego nie przeczyta?” — decyzja o sprawdzeniu odczytu skanów przez model multimodalny przed dodaniem osobnego OCR.
3. „porównaj plan z briefem” — sprawdzenie, czy plan obejmuje wszystkie obowiązkowe funkcje i kryteria odbioru.

## Błędy AI i poprawki

Codex zainstalował TypeScript 7, którego używana wersja typescript-eslint nie obsługiwała. Po zmianie na TypeScript 6.0 czysta instalacja, lint, test HTTP i build przeszły bez błędów.
