# Nexora API (and background worker). Build from the repo root: docker build -f backend/Dockerfile -t nexora-api .
# Model weights and datasets are NOT in the image: mount the NexoraData folder at /data.
FROM python:3.12-slim

# Tesseract with Tamil and Telugu reads scanned pages; curl is for the health check.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-tam tesseract-ocr-tel curl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/backend
COPY backend/pyproject.toml ./
COPY backend/app ./app
# The processor-only PyTorch is a fraction of the size of the default one.
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir ".[ai,ml,ocr]"

RUN useradd --create-home --uid 10001 nexora && mkdir -p /data && chown nexora /data
USER nexora
ENV PYTHONUTF8=1 PYTHONUNBUFFERED=1 NEXORA_DATA_DIR=/data HF_HOME=/data/huggingface TESSERACT_CMD=/usr/bin/tesseract
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD curl -fsS http://127.0.0.1:8000/api/v1/health || exit 1
# The worker runs as its own service (RUN_WORKER=false here): see compose.yaml.
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
