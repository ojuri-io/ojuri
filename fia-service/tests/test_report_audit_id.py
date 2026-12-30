"""Check which decision audit row a newly written report points to."""

import json
import os
import sys
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import UUID

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

AUDIT_ID = "11bcfd97-bd4e-404c-a8de-37577f1642dc"
EVENT = {
    "transaction_id": "txn-1",
    "sender_id": "sender-1",
    "amount": 10,
    "transaction_type": "TRANSFER",
    "decision": "DECLINE",
    "timestamp": 1715000000,
}


@pytest.fixture
def service():
    from src.llm.phi3_generator import Phi3ReportGenerator
    from src.main import FIAService
    from src.persistence.report_writer import ReportWriter

    # Use the real event and on-demand handlers without Kafka, Postgres or weights.
    fia = FIAService.__new__(FIAService)
    fia._writer = ReportWriter(Mock())
    fia._generator = Phi3ReportGenerator(
        SimpleNamespace(LLM_MODEL_PATH="test", DISABLE_LLM=True)
    )
    fia._processed = fia._duplicates = 0
    fia._retry_counts = {}
    return fia


def saved_snapshot(service):
    write = service._writer._db.execute_write_returning
    write.assert_called_once()
    return json.loads(write.call_args.args[1]["features_snapshot"])


def test_blocked_event_keeps_the_producer_audit_id(service):
    assert service.handle({**EVENT, "audit_id": AUDIT_ID})
    snapshot = saved_snapshot(service)
    assert snapshot["audit_id"] == AUDIT_ID
    assert snapshot["timestamp"] == EVENT["timestamp"]


def test_older_event_can_omit_audit_id(service):
    assert service.handle(EVENT.copy())
    assert "audit_id" not in saved_snapshot(service)


def test_on_demand_uses_the_loaded_row_id_even_with_an_override(service):
    row = {
        "id": UUID(AUDIT_ID),
        "transactionId": "txn-1",
        "senderId": "sender-1",
        "amount": 10,
        "transactionType": "TRANSFER",
    }
    service._writer._db.fetch_all.side_effect = [[], [row], []]
    _, status = service.create_report({"transaction_id": "txn-1", "audit_id": "other"})
    assert status == 201
    assert saved_snapshot(service)["audit_id"] == AUDIT_ID


def test_full_request_cannot_supply_its_own_audit_link(service):
    service._writer._db.fetch_all.return_value = []
    _, status = service.create_report({**EVENT, "audit_id": AUDIT_ID})
    assert status == 201
    assert "audit_id" not in saved_snapshot(service)
