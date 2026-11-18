"""Run the job worker on its own: `python -m app.worker` (set RUN_WORKER=false on the API then)."""

import asyncio
import logging

from app.worker.runner import from_settings


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    worker = from_settings()
    if worker is None:
        raise SystemExit("SUPABASE_URL and SUPABASE_SECRET_KEY are needed to run the worker")
    asyncio.run(worker.run_forever())


if __name__ == "__main__":
    main()
