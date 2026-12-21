import os
from pathlib import Path

APP_DIR = Path(os.environ.get("RESEARCHMATE_HOME") or Path(os.environ["LOCALAPPDATA"]) / "ResearchMate")
