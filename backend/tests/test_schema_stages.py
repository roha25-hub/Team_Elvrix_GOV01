from typing import get_args

from app.agents.recorder import Stage as RecorderStage
from app.schemas.grievance import Stage as ApiStage


def test_every_recorded_stage_can_be_returned_by_the_api():
    # A step the agent records but the API schema rejects would break loading that case.
    assert set(get_args(RecorderStage)) <= set(get_args(ApiStage))
