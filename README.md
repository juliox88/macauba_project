# OPTCG Meta Analytics · OP18

Dashboard quantitativo em modo escuro (HTML + CSS + JS puro, zero build) cruzando:
- **Fonte 1 (Torneios, Top Cuts e Decklists):** [**Egman Events**](https://deckbuilder.egmanevents.com/optcg/tournaments?format=OP18) — eventos `Large Official Event` da **OP18** (`23` torneios, `344` Top Cuts, `341` decklists).
- **Fonte 2 (Matriz de Matchups):** [**TCG Matchmaking**](https://stats.tcgmatchmaking.com/matchups) — Dataset **`LW - Standard`** (`20×20` matchups, `n` exato e split `1º / 2º` turno).

Todos os números, torneios e frequências de cartas são consumidos dinamicamente de [`data/meta_data.json`](data/meta_data.json).

## Estrutura
```
├── index.html                        # Estrutura + 4 abas + modal de ajuda
├── styles.css                        # Dark mode (#0f172a / #1e293b / #334155) + heatmap
├── app.js                            # Scatter SVG, Heatmap, Explorer, Simulador e lista de torneios
├── data/meta_data.json               # Fonte única de dados + timestamp last_updated
└── .github/
    ├── scripts/
    │   ├── requirements.txt          # playwright + requests
    │   └── update_data.py            # Coleta API Egman Events + Playwright TCGM + escrita atômica
    └── workflows/
        └── update_meta.yml           # Cron 2x/dia (08:00 e 20:00 BRT) + GitHub Pages
```

## Atualização Automática (2x ao Dia)
O workflow `.github/workflows/update_meta.yml` roda automaticamente às **08:00 e 20:00 (BRT)** (`cron: '0 11,23 * * *'`), ou manualmente via **Actions → Run workflow**.

**Regra de segurança estrita:** `data/meta_data.json` **só é sobrescrito se AMBAS as coletas (Egman Events e TCG Matchmaking) forem bem-sucedidas**. Em caso de falha temporária ou falta de sessão autenticada, o arquivo existente permanece intacto.

### Secret obrigatório para atualização automática da Fonte 2
Como `stats.tcgmatchmaking.com/matchups` exige login **Discord + Patreon (`CrewMate` ou `Yonko`)**, para o GitHub Actions conseguir atualizar também a matriz `20×20`:
1. Exporte o `storage_state` JSON da sua sessão autenticada com Playwright:
   ```bash
   playwright codegen --save-storage=auth.json https://stats.tcgmatchmaking.com/matchups
   ```
2. Salve o conteúdo do JSON em **Settings → Secrets and variables → Actions** com o nome **`TCGMATCHMAKING_STORAGE_STATE`**.

## Rodar localmente
```bash
python -m http.server 8000
# ou
npx serve .
```
Abra `http://localhost:8000`.
