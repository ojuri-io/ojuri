"""Contract between the report GET handlers, service and persistence layer."""

import os
import sys
from unittest.mock import Mock
from uuid import UUID

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

REPORT = UUID("20c28ea3-1b23-4354-b08e-5af7e7f794d3")


@pytest.fixture
def reports():
    from src.api.handler import FIAHttpHandler
    from src.main import FIAService
    from src.persistence.report_writer import ReportWriter

    db = Mock()
    service = FIAService.__new__(FIAService)
    service._writer = ReportWriter(db)
    handler = FIAHttpHandler.__new__(FIAHttpHandler)
    handler.service = service
    handler._respond = lambda code, body: (code, body)

    def get(path):
        handler.path = "/v1/reports" + path
        return handler._do_get_report()

    return get, db


def test_list_forwards_the_same_filters_to_count_and_page(reports):
    get, db = reports
    row = {"id": REPORT, "verdict": "UNCERTAIN"}
    db.fetch_all.side_effect = [[row], [(37,)]]
    code, body = get(
        "?status=GENERATED&verdict=UNCERTAIN&search=%20case%2B7%20&limit=10&offset=20"
    )

    assert code == 200
    assert body == {"reports": [row], "total": 37, "limit": 10, "offset": 20}
    page, count = db.fetch_all.call_args_list
    for call in (page, count):
        params = call.args[1]
        assert params["verdict"] == "UNCERTAIN"
        assert params["status"] == "GENERATED"
        assert params["search"] == "case+7"
        assert params["search_like"] == "%case+7%"
    assert page.args[1]["limit"] == 10
    assert page.args[1]["offset"] == 20


@pytest.mark.parametrize(
    "query,limit,offset",
    [
        ("", 25, 0),
        ("?limit=0&offset=-7", 1, 0),
        ("?limit=500&offset=201&search=%20", 200, 201),
    ],
)
def test_pagination_bounds_and_total_on_empty_pages(reports, query, limit, offset):
    get, db = reports
    total = 12 if offset else 0
    db.fetch_all.side_effect = [[], [(total,)]]
    assert get(query) == (
        200,
        {"reports": [], "total": total, "limit": limit, "offset": offset},
    )
    for call in db.fetch_all.call_args_list:
        assert call.args[1]["search_like"] is None


def test_detail_attaches_only_the_requested_reports_history(reports):
    get, db = reports
    turns = [
        {"role": "user", "content": "Why?"},
        {"role": "assistant", "content": "Review"},
    ]
    db.fetch_all.side_effect = [[{"id": REPORT}], turns]
    assert get(f"/{REPORT}") == (200, {"id": REPORT, "conversation": turns})
    report, history = db.fetch_all.call_args_list
    assert report.args[1] == {"id": str(REPORT)}
    assert history.args[1] == {"report_id": str(REPORT)}


def test_missing_report_does_not_fetch_history(reports):
    get, db = reports
    db.fetch_all.return_value = []
    assert get(f"/{REPORT}") == (404, {"error": "report not found"})
    db.fetch_all.assert_called_once()
