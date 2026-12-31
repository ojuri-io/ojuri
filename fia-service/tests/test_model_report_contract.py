"""Test the actual JSON boundary between model output and a saved FIA report."""

import json

import pytest

from src.llm.report_schema import InvestigationReport, ValidationError


def parse(**changes):
    data = {
        "verdict": "UNCERTAIN",
        "agent_confidence": 0.5,
        "recommended_action": "MANUAL_REVIEW",
        "key_indicators": [" unusual time ", " ", "new device"],
        "narrative": "A reviewer should confirm the device change.",
        **changes,
    }
    return InvestigationReport.model_validate_json(json.dumps(data, allow_nan=False))


@pytest.mark.parametrize(
    "verdict,action,expected",
    [
        (" Fraudulent ", "reject", ("FRAUD_CONFIRMED", "BLOCK")),
        ("confirmed-fraud", "contact", ("FRAUD_CONFIRMED", "CONTACT_CUSTOMER")),
        (" genuine ", "approve", ("LIKELY_LEGITIMATE", "RELEASE")),
        ("unsure", "review", ("UNCERTAIN", "MANUAL_REVIEW")),
        ("likely legitimate", "contact-customer", ("LIKELY_LEGITIMATE", "CONTACT_CUSTOMER")),
    ],
)
def test_normalized_model_labels_and_ordered_evidence(verdict, action, expected):
    report = parse(verdict=verdict, recommended_action=action)
    assert (report.verdict, report.recommended_action) == expected
    assert report.key_indicators == ["unusual time", "new device"]
    assert InvestigationReport.model_validate_json(report.model_dump_json()) == report


@pytest.mark.parametrize("confidence,count,length", [(0, 1, 10), (1, 10, 4000)])
def test_inclusive_boundaries(confidence, count, length):
    indicators = [f"signal {i}" for i in range(count)]
    report = parse(
        agent_confidence=confidence,
        key_indicators=indicators,
        narrative="x" * length,
    )
    assert report.agent_confidence == confidence
    assert report.key_indicators == indicators
    assert len(report.narrative) == length


@pytest.mark.parametrize(
    "field,value",
    [
        ("verdict", "possibly"),
        ("recommended_action", "later"),
        ("agent_confidence", -0.01),
        ("agent_confidence", 1.01),
        ("key_indicators", []),
        ("key_indicators", [" ", "\t"]),
        ("key_indicators", ["signal"] * 11),
        ("narrative", "x" * 9),
        ("narrative", "x" * 4001),
    ],
)
def test_invalid_model_output_identifies_the_field(field, value):
    with pytest.raises(ValidationError) as exc:
        parse(**{field: value})
    assert [err["loc"] for err in exc.value.errors()] == [(field,)]
