"""Provenance and threshold behavior for FIA reports produced without a model."""

from types import SimpleNamespace

import pytest

from src.llm.phi3_generator import Phi3ReportGenerator


@pytest.fixture
def generate():
    generator = Phi3ReportGenerator(
        SimpleNamespace(LLM_MODEL_PATH="test", DISABLE_LLM=True)
    )
    assert generator.model_version().endswith("-fallback")

    def report(**fields):
        result, _ = generator.generate(
            {"amount": 120, "transaction_type": "TRANSFER", **fields}
        )
        return result

    return report


@pytest.mark.parametrize(
    "stage,key", [("PRE_RULE", "rule_name"), ("POST_RULE", "ruleName")]
)
def test_rule_decline_preserves_stage_even_at_zero_score(generate, stage, key):
    result = generate(
        decision="DECLINE",
        decision_source=stage,
        fraud_probability=0.0,
        **{key: "review-limit"},
    )
    assert result.verdict == "FRAUD_CONFIRMED"
    assert result.recommended_action == "BLOCK"
    assert result.agent_confidence == pytest.approx(0.90)
    evidence = " ".join(result.key_indicators)
    assert "review-limit" in evidence and stage.lower() in evidence
    assert "informational" in evidence.lower()


def test_breaker_sentinel_is_not_a_model_score(generate):
    offline = generate(
        decision="DECLINE", decision_source="BREAKER_FALLBACK", fraud_probability=1
    )
    scored = generate(decision="DECLINE", decision_source="ML", fraud_probability=1)
    assert offline.verdict == "UNCERTAIN"
    assert offline.recommended_action == "MANUAL_REVIEW"
    assert offline.agent_confidence == 0.50
    assert "circuit-breaker" in " ".join(offline.key_indicators)
    assert not any("ML probability" in item for item in offline.key_indicators)
    assert scored.verdict == "FRAUD_CONFIRMED"
    assert scored.agent_confidence == 0.95


@pytest.mark.parametrize(
    "decision,score,verdict,action",
    [
        ("DECLINE", 0.849, "UNCERTAIN", "MANUAL_REVIEW"),
        ("DECLINE", 0.85, "FRAUD_CONFIRMED", "BLOCK"),
        ("ACCEPT", 0.649, "LIKELY_LEGITIMATE", "RELEASE"),
        ("ACCEPT", 0.65, "UNCERTAIN", "MANUAL_REVIEW"),
    ],
)
def test_legacy_events_without_source_use_model_thresholds(
    generate, decision, score, verdict, action
):
    legacy = generate(decision=decision, fraud_probability=score)
    explicit = generate(
        decision=decision, fraud_probability=score, decision_source="ML"
    )
    assert legacy == explicit
    assert (legacy.verdict, legacy.recommended_action) == (verdict, action)
