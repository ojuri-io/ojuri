import os
import sys
from types import SimpleNamespace

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


@pytest.mark.parametrize(
    "report, expected",
    [
        ({"agentConfidence": 0.0}, "0.0"),
        ({"agentConfidence": 0.0, "agent_confidence": 0.9}, "0.0"),
        ({"agent_confidence": 0.4}, "0.4"),
        ({"agentConfidence": None, "agent_confidence": 0.5}, "0.5"),
    ],
)
def test_chat_prompt_uses_report_confidence(report, expected):
    from src.llm.phi3_generator import Phi3ReportGenerator

    generator = Phi3ReportGenerator(SimpleNamespace(LLM_MODEL_PATH="test", DISABLE_LLM=True))

    prompt = generator._build_chat_prompt(report, [], "How confident is the agent?")

    assert f"- confidence: {expected}" in prompt.splitlines()
