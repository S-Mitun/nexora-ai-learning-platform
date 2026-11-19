"""Hermetic test configuration: never read backend/.env, never call real services."""

import os

os.environ["NEXORA_ENV_FILE"] = ""
os.environ["ENVIRONMENT"] = "test"
os.environ["SUPABASE_URL"] = "https://test-project.supabase.co"
os.environ["SUPABASE_PUBLISHABLE_KEY"] = "sb_publishable_test"
os.environ["RUN_WORKER"] = "false"  # tests never start the background worker
os.environ["OFFICE_CONVERTER"] = "off"  # tests never drive PowerPoint/Word
