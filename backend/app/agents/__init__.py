"""The CivicResolve agent: LangGraph workflows for the 7 stages shown in the UI.

  intake.py    intake -> classification -> duplicate -> routing -> ownership
  evidence.py  evidence checks + photo comparison -> waits for human approval
  handover.py  hand-over note when a case moves between departments

Design rules:
  * Plain code first; Gemini only where judgment is needed (1 call per decision).
  * The agent never closes or approves a case. It records steps and recommends.
  * If Gemini is unavailable the step is marked Failed/Uncertain and a human takes
    over - the report is never lost and nothing is guessed.
"""
