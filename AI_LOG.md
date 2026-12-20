# AI Log — PDF Insight

## Wykorzystane narzędzia

- ChatGPT — analiza wymagań i wybór architektury aplikacji.
- Codex — weryfikacja wymagań z oryginalnym briefem, konfiguracja repozytorium i zależności.

## Kluczowe prompty

1. „rozpisz co trzeba zrobić i zaplanujmy pracę” — podział wymagań na funkcje obowiązkowe i dodatki.
2. „czy potrzebny jest OCR? AI tego nie przeczyta?” — decyzja o sprawdzeniu odczytu skanów przez model multimodalny przed dodaniem osobnego OCR.
3. „porównaj plan z briefem” — sprawdzenie, czy plan obejmuje wszystkie obowiązkowe funkcje i kryteria odbioru.

## Błędy AI i poprawki

Codex dobrał polecenie PowerShell, które w tym środowisku nie zapisało zmian w dokumentacji. Po sprawdzeniu zawartości plików Codex powtórzył edycję w Node.js i zweryfikował wynik za pomocą Git.
