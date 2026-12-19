"""The intake workflow stops at a failed step instead of carrying on."""

from app.agents.intake import _after_classify, intake_graph


def test_rejected_report_stops_after_classification():
    assert _after_classify({"rejected": "Your photo doesn't show the problem"}) == "stop"
    assert _after_classify({"rejected": None}) == "continue"


def test_graph_has_no_path_from_a_rejection_to_routing():
    edges = {(e.source, e.target) for e in intake_graph.get_graph().edges}
    assert ("classify", "__end__") in edges          # stop
    assert ("classify", "dedupe") in edges           # continue only when nothing failed
    assert ("classify", "route") not in edges
