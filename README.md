# OPTCG Meta Analytics · OP18

Dashboard quantitativo em modo escuro (HTML + CSS + JS puro, zero build) cruzando:
- **Fonte 1:** `meta-optcg` — Torneios `Large Official Event` da **OP18** (`23` eventos, `344` Top Cuts, `341` listas).
- **Fonte 2:** `stats.tcgmatchmaking.com/matchups` — Dataset **`LW - Standard`** (`20×20` matchups, `n` exato e split `1º / 2º` turno).

Todos os dados são consumidos dinamicamente de [`data/meta_data.json`](data/meta_data.json) — nenhum número fica fixo no código front-end.

## Estrutura
```
├── index.html                        # Estrutura + 4 abas + modal de ajuda
├── styles.css                        # Dark mode (#0f172a / #1e293b / #334155) + heatmap
├── app.js                            # Consumo dinâmico, Scatter SVG, Heatmap, Explorer e Simulador
├── data/meta_data.json               # Fonte única de dados + timestamp last_updated
└── .github/
    ├── scripts/
    │   ├── requirements.txt          # playwright + requests
    │   └── update_data.py            # Coleta segura + recálculo de EV + escrita atômica
    └── workflows/
        └── update_meta.yml           # Cron 2x/dia (08:00 e 20:00 BRT) + GitHub Pages
```

## Rodar localmente
Como o navegador bloqueia `fetch()` em `file://`, suba um servidor estático simples na pasta do projeto:
```bash
python -m http.server 8000
# ou
npx serve .
```
Depois abra `http://localhost:8000`.

## Publicar no GitHub Pages com atualização 2x/dia
1. Suba este repositório para o GitHub (branch `main`).
2. Em **Settings → Pages → Build and deployment**, selecione **Source: GitHub Actions**.
3. O workflow `.github/workflows/update_meta.yml` rodará automaticamente às **08:00 e 20:00 (BRT)** (`cron: '0 11,23 * * *'`), fará commit/push apenas se `data/meta_data.json` mudar e publicará no GitHub Pages.
4. Para forçar uma atualização manual, vá em **Actions → Atualizar Metagame OP18 & Publicar GitHub Pages → Run workflow**.

### Secret opcional para a Fonte 2 (TCG Matchmaking)
Como `/matchups` no `stats.tcgmatchmaking.com` exige login **Discord + Patreon (`CrewMate` ou `Yonko`)**, para atualizar também a matriz `20×20` automaticamente no GitHub Actions:
1. Exporte o `storage_state` JSON da sua sessão autenticada do Playwright (ex.: `playwright codegen --save-storage=auth.json https://stats.tcgmatchmaking.com/matchups`).
2. Adicione o conteúdo do JSON em **Settings → Secrets and variables → Actions** com o nome **`TCGMATCHMAKING_STORAGE_STATE`**.
3. Sem esse secret, o script roda com `--preserve-s2-on-auth`: atualiza automaticamente os dados da Fonte 1 (`meta-optcg`), recalcula o **EV Ponderado** e preserva intacta a última matriz válida da Fonte 2 em `data/meta_data.json`.
