"""Controle Financeiro — API em Python (FastAPI) + SQLite.

Autor: Guilherme Broggio Sousa (Morgadoxss).

Controle financeiro pessoal: receitas, despesas, meta mensal de economia,
gráficos por categoria e evolução dos últimos 6 meses, exportação em CSV.
Os dados de exemplo são fictícios e gerados na primeira execução.
"""

import csv
import io
import os
import random
import sqlite3
from contextlib import contextmanager
from datetime import date
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("DATABASE_PATH", BASE_DIR / "financeiro.db"))

app = FastAPI(title="Controle Financeiro", version="1.0.0")


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response

CATEGORIAS_RECEITA = ["Salário", "Freelance", "Outros"]
CATEGORIAS_DESPESA = [
    "Moradia", "Mercado", "Transporte", "Contas", "Lazer",
    "Saúde", "Educação", "Assinaturas", "Outros",
]
FORMAS_PAGAMENTO = ["Pix", "Cartão de crédito", "Débito", "Dinheiro", "Boleto"]


@contextmanager
def get_db():
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def parse_month(month: str) -> date:
    try:
        ano, mes = int(month[:4]), int(month[5:7])
        return date(ano, mes, 1)
    except ValueError:
        raise HTTPException(status_code=422, detail="Mês inválido; use AAAA-MM (01 a 12).")


def sanitize_csv_cell(value: object) -> str:
    text = str(value if value is not None else "")
    if text.startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + text
    return text


def meses_atras(referencia: date, quantidade: int) -> date:
    ano, mes = referencia.year, referencia.month - quantidade
    while mes <= 0:
        mes += 12
        ano -= 1
    return date(ano, mes, 1)


def gerar_seed(conn: sqlite3.Connection) -> None:
    """Dados fictícios de 6 meses, alinhados com a demonstração estática."""
    rng = random.Random(42)
    hoje = date.today()
    lancamentos = []

    for offset in (5, 4, 3, 2, 1, 0):
        inicio = meses_atras(hoje, offset)
        ultimo_dia = hoje.day if offset == 0 else 28

        def dia(d: int) -> str:
            return date(inicio.year, inicio.month, min(d, ultimo_dia)).isoformat()

        lancamentos += [
            ("receita", "Salário mensal", 3600.00, "Salário", dia(5), "Pix"),
            ("despesa", "Aluguel", 1100.00, "Moradia", dia(10), "Boleto"),
            ("despesa", "Conta de luz", round(rng.uniform(95, 160), 2), "Contas", dia(15), "Boleto"),
            ("despesa", "Internet fibra", 99.90, "Contas", dia(12), "Cartão de crédito"),
            ("despesa", "Celular", 54.90, "Contas", dia(18), "Cartão de crédito"),
            ("despesa", "Vale-transporte", 220.00, "Transporte", dia(6), "Débito"),
            ("despesa", "Streaming de vídeo", 39.90, "Assinaturas", dia(8), "Cartão de crédito"),
            ("despesa", "Streaming de música", 21.90, "Assinaturas", dia(8), "Cartão de crédito"),
            ("despesa", "Academia", 89.90, "Saúde", dia(7), "Cartão de crédito"),
            ("despesa", "Curso online", 49.90, "Educação", dia(20), "Cartão de crédito"),
        ]
        for semana in range(4):
            lancamentos.append((
                "despesa", "Mercado da semana",
                round(rng.uniform(180, 320), 2), "Mercado",
                dia(3 + semana * 7), "Débito",
            ))
        for _ in range(3):
            lancamentos.append((
                "despesa", rng.choice(["Cinema", "Restaurante", "Show", "Jogo novo"]),
                round(rng.uniform(45, 180), 2), "Lazer",
                dia(rng.randint(1, ultimo_dia)), "Pix",
            ))
        for _ in range(2):
            lancamentos.append((
                "despesa", rng.choice(["Combustível", "Uber", "Estacionamento"]),
                round(rng.uniform(35, 150), 2), "Transporte",
                dia(rng.randint(1, ultimo_dia)), "Cartão de crédito",
            ))
        if offset != 1:
            lancamentos.append((
                "receita", "Trabalho freelance",
                round(rng.uniform(400, 900), 2), "Freelance",
                dia(rng.randint(10, ultimo_dia)), "Pix",
            ))

    conn.executemany(
        "INSERT INTO transactions (type, description, amount, category, date, payment_method)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        lancamentos,
    )
    conn.execute(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('monthly_goal', '800')"
    )
    conn.commit()


def iniciar_banco() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                type TEXT NOT NULL CHECK (type IN ('receita', 'despesa')),
                description TEXT NOT NULL,
                amount REAL NOT NULL CHECK (amount > 0),
                category TEXT NOT NULL,
                date TEXT NOT NULL,
                payment_method TEXT NOT NULL DEFAULT 'Pix'
            );
            CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            """
        )
        total = conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]
        if total == 0:
            gerar_seed(conn)


iniciar_banco()


class Lancamento(BaseModel):
    type: str = Field(pattern="^(receita|despesa)$")
    description: str = Field(min_length=1, max_length=120)
    amount: float = Field(gt=0)
    category: str = Field(min_length=1, max_length=60)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    payment_method: str = "Pix"

    @field_validator("date")
    @classmethod
    def validate_date(cls, value: str) -> str:
        date.fromisoformat(value)
        return value


class Meta(BaseModel):
    monthly_goal: float = Field(ge=0)


def linha_para_dict(row: sqlite3.Row) -> dict:
    return dict(row)


@app.get("/api/health")
def health():
    with get_db() as conn:
        total = conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]
    return {"ok": True, "transactions": total}


@app.get("/api/meta")
def meta():
    return {
        "categorias_receita": CATEGORIAS_RECEITA,
        "categorias_despesa": CATEGORIAS_DESPESA,
        "formas_pagamento": FORMAS_PAGAMENTO,
    }


@app.get("/api/transactions")
def listar(
    month: str = Query(pattern=r"^\d{4}-\d{2}$"),
    type: str | None = None,
    category: str | None = None,
):
    parse_month(month)
    sql = "SELECT * FROM transactions WHERE substr(date, 1, 7) = ?"
    params: list = [month]
    if type:
        sql += " AND type = ?"
        params.append(type)
    if category:
        sql += " AND category = ?"
        params.append(category)
    sql += " ORDER BY date DESC, id DESC"
    with get_db() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [linha_para_dict(r) for r in rows]


@app.post("/api/transactions", status_code=201)
def criar(lancamento: Lancamento):
    with get_db() as conn:
        cursor = conn.execute(
            "INSERT INTO transactions (type, description, amount, category, date, payment_method)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (lancamento.type, lancamento.description.strip(), round(lancamento.amount, 2),
             lancamento.category, lancamento.date, lancamento.payment_method),
        )
        row = conn.execute(
            "SELECT * FROM transactions WHERE id = ?", (cursor.lastrowid,)
        ).fetchone()
    return linha_para_dict(row)


@app.put("/api/transactions/{transaction_id}")
def editar(transaction_id: int, lancamento: Lancamento):
    with get_db() as conn:
        cursor = conn.execute(
            "UPDATE transactions SET type = ?, description = ?, amount = ?, category = ?,"
            " date = ?, payment_method = ? WHERE id = ?",
            (lancamento.type, lancamento.description.strip(), round(lancamento.amount, 2),
             lancamento.category, lancamento.date, lancamento.payment_method, transaction_id),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Lançamento não encontrado")
        row = conn.execute(
            "SELECT * FROM transactions WHERE id = ?", (transaction_id,)
        ).fetchone()
    return linha_para_dict(row)


@app.delete("/api/transactions/{transaction_id}")
def excluir(transaction_id: int):
    with get_db() as conn:
        cursor = conn.execute("DELETE FROM transactions WHERE id = ?", (transaction_id,))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Lançamento não encontrado")
    return {"ok": True}


@app.get("/api/summary")
def resumo(month: str = Query(pattern=r"^\d{4}-\d{2}$")):
    referencia = parse_month(month)
    chaves = [meses_atras(referencia, offset).strftime("%Y-%m") for offset in range(5, -1, -1)]
    with get_db() as conn:
        totais = conn.execute(
            "SELECT type, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS qtd"
            " FROM transactions WHERE substr(date, 1, 7) = ? GROUP BY type",
            (month,),
        ).fetchall()
        receitas = despesas = 0.0
        qtd = 0
        for row in totais:
            qtd += row["qtd"]
            if row["type"] == "receita":
                receitas = row["total"]
            else:
                despesas = row["total"]

        por_categoria = conn.execute(
            "SELECT category, SUM(amount) AS total FROM transactions"
            " WHERE substr(date, 1, 7) = ? AND type = 'despesa'"
            " GROUP BY category ORDER BY total DESC",
            (month,),
        ).fetchall()

        linhas_evolucao = conn.execute(
            "SELECT substr(date, 1, 7) AS ym, type, COALESCE(SUM(amount), 0) AS total"
            " FROM transactions WHERE substr(date, 1, 7) BETWEEN ? AND ?"
            " GROUP BY ym, type",
            (chaves[0], chaves[-1]),
        ).fetchall()
        mapa_evolucao: dict[str, dict[str, float]] = {}
        for r in linhas_evolucao:
            mapa_evolucao.setdefault(r["ym"], {})[r["type"]] = r["total"]
        evolucao = [
            {
                "month": chave,
                "receitas": round(mapa_evolucao.get(chave, {}).get("receita", 0.0), 2),
                "despesas": round(mapa_evolucao.get(chave, {}).get("despesa", 0.0), 2),
            }
            for chave in chaves
        ]

        meta_row = conn.execute(
            "SELECT value FROM settings WHERE key = 'monthly_goal'"
        ).fetchone()

    saldo = round(receitas - despesas, 2)
    meta_valor = float(meta_row["value"]) if meta_row else 0.0
    return {
        "month": month,
        "receitas": round(receitas, 2),
        "despesas": round(despesas, 2),
        "saldo": saldo,
        "lancamentos": qtd,
        "meta_mensal": meta_valor,
        "meta_progresso_pct": (
            round(max(saldo, 0) / meta_valor * 100, 1) if meta_valor > 0 else 0
        ),
        "despesas_por_categoria": [
            {"category": r["category"], "total": round(r["total"], 2)}
            for r in por_categoria
        ],
        "evolucao_6_meses": evolucao,
    }


@app.put("/api/goal")
def definir_meta(meta: Meta):
    with get_db() as conn:
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('monthly_goal', ?)"
            " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (str(meta.monthly_goal),),
        )
    return {"ok": True, "monthly_goal": meta.monthly_goal}


@app.get("/api/export.csv")
def exportar(month: str = Query(pattern=r"^\d{4}-\d{2}$")):
    parse_month(month)
    with get_db() as conn:
        rows = conn.execute(
            "SELECT date, type, description, category, payment_method, amount"
            " FROM transactions WHERE substr(date, 1, 7) = ? ORDER BY date, id",
            (month,),
        ).fetchall()

    buffer = io.StringIO()
    buffer.write("\ufeff")
    writer = csv.writer(buffer, delimiter=";")
    writer.writerow(["Data", "Tipo", "Descrição", "Categoria", "Forma de pagamento", "Valor (R$)"])
    for r in rows:
        ano, mes, dia = r["date"].split("-")
        writer.writerow([
            f"{dia}/{mes}/{ano}",
            sanitize_csv_cell(r["type"]),
            sanitize_csv_cell(r["description"]),
            sanitize_csv_cell(r["category"]),
            sanitize_csv_cell(r["payment_method"]),
            f"{r['amount']:.2f}".replace(".", ","),
        ])
    return PlainTextResponse(
        buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="financeiro-{month}.csv"'},
    )


@app.get("/")
def index():
    return FileResponse(BASE_DIR / "static" / "index.html")


app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
