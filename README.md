# Controle Financeiro

> **No ar, testável agora (GitHub Pages):** https://morgadoxss.github.io/controle-financeiro/ · **Portfólio:** https://morgadoxss.github.io/portfolio/ · **Autor:** Guilherme Broggio Sousa ([@Morgadoxss](https://github.com/Morgadoxss))

![Tela real do Controle Financeiro](docs/preview.jpg)

Site de controle financeiro pessoal que desenvolvi em **Python**: lançar receitas e
despesas, acompanhar o saldo do mês, bater a meta de economia e enxergar para
onde o dinheiro vai — em um dashboard sóbrio, no estilo de relatório Power BI.

> Os lançamentos que aparecem ao abrir são fictícios (gerados como exemplo).
> Nenhum dado financeiro real está no código.

## Estudo de caso

- **Problema:** sem registrar receitas e despesas de forma estruturada, o dinheiro do mês some sem visibilidade por categoria e a meta de economia fica só na intenção.
- **O que eu fiz:** desenvolvi em Python uma API REST (FastAPI + SQLite) com dashboard estilo Power BI contendo segmentador mensal, KPIs, barra de meta, gráficos por categoria e evolução de 6 meses, mais exportação em CSV compatível com Excel.
- **Resultado:** aplicação financeira no ar no GitHub Pages para testar lançamentos, filtros por mês/categoria e exportação de CSV pronto para análise no Excel ou Power BI.

## O que faz

- **Lançamentos** de receita e despesa: descrição, valor, categoria, data e
  forma de pagamento (Pix, cartão de crédito, débito, dinheiro, boleto)
- **Segmentador de mês** filtrando o relatório inteiro, mais filtros por tipo
  e categoria
- **Cartões de KPI**: receitas, despesas, saldo e quantidade de lançamentos
- **Meta mensal de economia** com barra de progresso
- **Gráfico de despesas por categoria** e **receitas x despesas dos últimos
  6 meses**
- **Editar e excluir** lançamentos
- **Exportar CSV** do mês (abre direto no Excel, com `;` e vírgula decimal)
- Tema claro padrão, com tema escuro opcional; funciona bem no celular

## Stack

- **Python 3.12** com **FastAPI** (API REST) e **Uvicorn**
- **SQLite** para persistência (sem servidor de banco separado)
- Front em HTML/CSS/JavaScript puro, servido pelo próprio FastAPI — sem build
- Front publicado no **GitHub Pages** (`render.yaml` mantido como opção para o backend)

## Como rodar

```bash
python -m venv .venv
source .venv/bin/activate   # no Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app:app --reload
```

Abra http://localhost:8000 — na primeira execução o banco `financeiro.db` é
criado e populado com os dados fictícios de exemplo.

## API

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/health` | Estado do serviço e total de lançamentos |
| GET | `/api/transactions?month=AAAA-MM&type=&category=` | Lista lançamentos com filtros |
| POST | `/api/transactions` | Cria lançamento |
| PUT | `/api/transactions/{id}` | Edita lançamento |
| DELETE | `/api/transactions/{id}` | Exclui lançamento |
| GET | `/api/summary?month=AAAA-MM` | KPIs, meta, categorias e evolução de 6 meses |
| PUT | `/api/goal` | Define a meta mensal de economia |
| GET | `/api/export.csv?month=AAAA-MM` | CSV do mês |

## Estrutura

```
controle-financeiro/
├── app.py              # API FastAPI + SQLite + seed fictício
├── static/index.html   # dashboard (HTML/CSS/JS puro)
├── requirements.txt
└── render.yaml
```

## Deploy

O front está publicado no **GitHub Pages** em https://morgadoxss.github.io/controle-financeiro/.

Para rodar o backend FastAPI + SQLite no Render Free (`render.yaml` opcional), note que o disco é efêmero: ao reiniciar, o SQLite volta aos dados de exemplo. Para uso real contínuo, basta trocar o SQLite por um Postgres gerenciado — a API já está isolada para isso.

## Autor

Desenvolvido por **Guilherme Broggio Sousa** ([@Morgadoxss](https://github.com/Morgadoxss)),
estudante de Análise e Desenvolvimento de Sistemas (ADS) na UMC.

**Site (GitHub Pages):** https://morgadoxss.github.io/controle-financeiro/
