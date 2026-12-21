import sys

from .config import APP_DIR

def main():
    APP_DIR.mkdir(parents=True, exist_ok=True)
    if sys.argv[1:] == ["papers"]:
        from .paper_sense import main as service
    elif sys.argv[1:] == ["chat"]:
        from .codex_chat import main as service
    elif sys.argv[1:] == ["check"]:
        from .diagnostics import main as service
    else:
        raise SystemExit("Usage: python -m researchmate {papers|chat|check}")
    service()

if __name__ == "__main__":
    main()
