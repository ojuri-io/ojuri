"""Exercise the report order with the HTTP parameters and a small in-memory table."""

import sqlite3

import pytest

from src.api.handler import FIAHttpHandler
from src.main import FIAService
from src.persistence.report_writer import ReportWriter


@pytest.fixture
def listing():
    with sqlite3.connect(":memory:") as conn:
        conn.row_factory = sqlite3.Row
        conn.execute(
            """CREATE TABLE investigationReports
            (id, transactionId, senderId, amount, transactionType, verdict,
             recommendedAction, agentConfidence, status, createdAt, narrative)"""
        )
        conn.executemany(
            "INSERT INTO investigationReports (id, createdAt, amount, agentConfidence, verdict) "
            "VALUES (?, ?, ?, ?, ?)",
            [(4, 2, None, None, "UNCERTAIN"), (1, 1, 400, 0, "UNCERTAIN"),
             (3, 2, 600, 0.4, "UNCERTAIN"), (2, 2, 200, 0.6, "UNCERTAIN"),
             (5, 3, 800, 0, "OTHER")],
        )

        class Database:
            @staticmethod
            def fetch_all(sql, params):
                return conn.execute(sql.replace("ILIKE", "LIKE"), params).fetchall()

        service = FIAService.__new__(FIAService)
        service._writer = ReportWriter(Database())
        handler = FIAHttpHandler.__new__(FIAHttpHandler)

        def fetch(order, offset):
            handler.path = f"/v1/reports?limit=2&offset={offset}&verdict=UNCERTAIN{order}"
            return service.list_reports(**handler._list_params())

        yield fetch
    conn.close()


@pytest.mark.parametrize(
    "order,expected",
    [
        ("", [2, 3, 4, 1]),
        ("&sort=oldest", [1, 2, 3, 4]),
        ("&sort=amount_desc", [3, 1, 2, 4]),
        ("&sort=confidence_asc", [1, 3, 2, 4]),
        ("&sort=unrecognized", [2, 3, 4, 1]),
    ],
)
def test_order_across_filtered_pages(listing, order, expected):
    pages = [listing(order, offset) for offset in (0, 2)]
    assert [page["total"] for page in pages] == [4, 4]
    assert [r["id"] for page in pages for r in page["rows"]] == expected
