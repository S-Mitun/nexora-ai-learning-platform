"""A helper that starts and then never answers (for test_checker: the runner must end it)."""

import json
import sys
import time

if __name__ == "__main__":
    print(json.dumps({"ready": True}), flush=True)
    for _line in sys.stdin:
        time.sleep(60)
