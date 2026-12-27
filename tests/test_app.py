import os
import tempfile
import unittest
from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

_tmpdir = tempfile.TemporaryDirectory()
os.environ["DATABASE_PATH"] = str(Path(_tmpdir.name) / "test_financeiro.db")

import app as backend  # noqa: E402


class ControleFinanceiroApiTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(backend.app)

    def test_invalid_month_and_date_return_422(self):
        self.assertEqual(self.client.get("/api/summary?month=2026-99").status_code, 422)
        self.assertEqual(self.client.get("/api/transactions?month=2026-00").status_code, 422)
        resp = self.client.post(
            "/api/transactions",
            json={
                "type": "despesa",
                "description": "Data inválida",
                "amount": 50.0,
                "category": "Outros",
                "date": "2026-02-31",
                "payment_method": "Pix",
            },
        )
        self.assertEqual(resp.status_code, 422)

    def test_summary_has_6_months_evolution_seeded(self):
        month = date.today().strftime("%Y-%m")
        resp = self.client.get(f"/api/summary?month={month}")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(len(data["evolucao_6_meses"]), 6)
        self.assertTrue(all(m["receitas"] > 0 for m in data["evolucao_6_meses"]))
        self.assertEqual(data["meta_mensal"], 800.0)

    def test_csv_export_has_bom_and_neutralizes_formulas(self):
        month = "2025-01"
        created = self.client.post(
            "/api/transactions",
            json={
                "type": "despesa",
                "description": "=SUM(A1:A2)",
                "amount": 12.5,
                "category": "Outros",
                "date": "2025-01-10",
                "payment_method": "Pix",
            },
        )
        self.assertEqual(created.status_code, 201)
        tx_id = created.json()["id"]
        try:
            csv_resp = self.client.get(f"/api/export.csv?month={month}")
            self.assertEqual(csv_resp.status_code, 200)
            self.assertTrue(csv_resp.text.startswith("\ufeff"))
            self.assertIn("'=SUM(A1:A2)", csv_resp.text)
        finally:
            self.client.delete(f"/api/transactions/{tx_id}")

    def test_crud_and_security_headers(self):
        created = self.client.post(
            "/api/transactions",
            json={
                "type": "receita",
                "description": "Bonus teste",
                "amount": 250.0,
                "category": "Outros",
                "date": "2025-02-15",
                "payment_method": "Pix",
            },
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(created.headers.get("x-frame-options"), "SAMEORIGIN")
        tx_id = created.json()["id"]

        updated = self.client.put(
            f"/api/transactions/{tx_id}",
            json={
                "type": "receita",
                "description": "Bonus editado",
                "amount": 300.0,
                "category": "Outros",
                "date": "2025-02-15",
                "payment_method": "Pix",
            },
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["amount"], 300.0)

        deleted = self.client.delete(f"/api/transactions/{tx_id}")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(self.client.delete(f"/api/transactions/{tx_id}").status_code, 404)


if __name__ == "__main__":
    unittest.main()
