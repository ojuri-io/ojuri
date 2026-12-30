"""FIA should not acknowledge chat turns that lost a concurrent write."""

import os
import sys
from unittest.mock import Mock

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


@pytest.fixture
def service():
    from src.main import FIAService
    from src.persistence.report_writer import ReportWriter

    fia = FIAService.__new__(FIAService)
    fia._writer = ReportWriter(Mock())
    fia._writer.get_by_id = Mock(return_value={"transactionId": "txn-1"})
    fia._writer.get_conversation = Mock(return_value=[])
    fia._writer.next_turn_index = Mock(return_value=0)
    fia._generator = Mock()
    fia._generator.chat.return_value = ("answer", 10)
    fia._generator.model_version.return_value = "test"
    return fia


def test_lost_question_does_not_create_an_orphan_reply(service):
    write = service._writer._db.execute_write_returning
    write.return_value = []
    body, status = service.add_message("report-1", "question")

    assert status == 409
    assert "question not saved" in body["error"]
    assert "user_turn" not in body and "assistant_turn" not in body
    service._generator.chat.assert_not_called()
    write.assert_called_once()


def test_lost_answer_does_not_claim_success_or_resend(service):
    write = service._writer._db.execute_write_returning
    write.side_effect = [[("question-id",)], []]
    body, status = service.add_message("report-1", "question")

    assert status == 409
    assert "question saved" in body["error"]
    assert "assistant_turn" not in body
    assert write.call_count == 2


def test_generation_error_keeps_the_saved_question(service):
    write = service._writer._db.execute_write_returning
    write.return_value = [("question-id",)]
    service._generator.chat.side_effect = RuntimeError("generation failed")

    body, status = service.add_message("report-1", "question")

    assert status == 500
    assert "assistant_turn" not in body
    write.assert_called_once()


def test_both_turns_saved(service):
    write = service._writer._db.execute_write_returning
    write.side_effect = [[("question-id",)], [("answer-id",)]]
    body, status = service.add_message("report-1", "question")

    assert status == 201
    assert body["user_turn"]["content"] == "question"
    assert body["assistant_turn"]["content"] == "answer"
