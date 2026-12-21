# Macaúba TCG — Leader Breakdown dos Torneios

Painel visual, simples e lúdico com o **Leader Breakdown** oficial dos torneios de *One Piece Card Game* do **[@macaubatcg](https://www.instagram.com/macaubatcg/)** (Fortaleza, CE).

## Fonte Oficial Exclusiva
Todos os números, placares, Top Cuts e presenças de líderes vêm **exclusivamente dos 22 posts oficiais do Instagram `@macaubatcg`** (da 14ª à 39ª edição, incluindo *On The Line 01*, *On The Line 02*, *Torneio Estrutural 01* e *3v3 1ª edição*), sem dados externos.

- **21 edições com tabela completa de líderes** (Top Cut + Meta Breakdown)
- **1 edição apenas com fotos no post** (`26ª edição`, 29 jogadores — pronta para receber os líderes via aba *Importar Reports* caso a tabela seja enviada)

## Como abrir localmente
No PowerShell (sem precisar de Node nem Python):

```powershell
.\scripts\serve.ps1
```

Depois abra `http://localhost:8080` no navegador.

## Como atualizar com novas edições
1. **Direto pelo site (aba `📷 Importar Reports`):** arraste os prints do novo post do `@macaubatcg`, leia via **Visão IA (Gemini)** ou **OCR Local gratuito (Tesseract.js)**, revise e clique em **Baixar tournaments.json** para substituir `data/tournaments.json`.
2. **Em lote por pasta local:** coloque os prints em `reports_inbox\` e execute `.\scripts\import_reports.ps1` com `$env:GEMINI_API_KEY`.
