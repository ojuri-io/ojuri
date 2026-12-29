"""Exercise the on-demand report handler through to the database write."""

import os
import sys
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


def audit_row(decision, score):
    return {
        "transactionId": "txn-1",
        "senderId": "sender-1",
        "amount": 10,
        "transactionType": "TRANSFER",
        "finalDecision": decision,
        "championScore": score,
    }


def post_report(body, audit=None):
    from src.api.handler import FIAHttpHandler
    from src.llm.phi3_generator import Phi3ReportGenerator
    from src.main import FIAService
    from src.persistence.report_writer import ReportWriter

    # Skip the live Kafka and Postgres connections. Look up an existing
    # report, optionally read the audit row, then re-read the saved report.
    db = Mock()
    reads = [[]]
    if audit is not None:
        reads.append([audit])
    reads.append([{"transactionId": "txn-1"}])
    db.fetch_all.side_effect = reads
    service = FIAService.__new__(FIAService)
    service._writer = ReportWriter(db)
    service._generator = Phi3ReportGenerator(
        SimpleNamespace(LLM_MODEL_PATH="test", DISABLE_LLM=True)
    )
    handler = Mock(service=service)
    handler._read_json_body.return_value = body

    FIAHttpHandler._do_create_report(handler)

    assert handler._respond.call_args.args[0] == 201
    db.execute_write_returning.assert_called_once()
    return db.execute_write_returning.call_args.args[1]


@pytest.mark.parametrize(
    "decision, score, verdict",
    [("ACCEPT", 0.12, "LIKELY_LEGITIMATE"), ("DECLINE", 0.94, "FRAUD_CONFIRMED")],
)
def test_investigate_uses_audited_decision_and_score(decision, score, verdict):
    saved = post_report({"transactionId": "txn-1"}, audit_row(decision, score))

    assert saved["ml_decision"] == decision
    assert saved["ml_fraud_probability"] == score
    assert saved["verdict"] == verdict


def test_explicit_decision_and_zero_score_override_audit():
    saved = post_report(
        {"transaction_id": "txn-1", "decision": "ACCEPT", "fraud_probability": 0.0},
        audit_row("DECLINE", 0.94),
    )

    assert saved["ml_decision"] == "ACCEPT"
    assert saved["ml_fraud_probability"] == 0.0


def test_full_event_keeps_defaults_without_an_audit_lookup():
    saved = post_report(
        {
            "transaction_id": "txn-1",
            "sender_id": "sender-1",
            "amount": 10,
            "transaction_type": "TRANSFER",
        }
    )

    assert saved["ml_decision"] == "DECLINE"
    assert saved["ml_fraud_probability"] == 0.0
