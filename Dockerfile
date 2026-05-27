FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/app/models \
    UPLOADS_DIR=/app/uploads

WORKDIR /app

# ctranslate2가 OpenMP(libgomp)를 사용한다. PyAV는 자체 ffmpeg 라이브러리를
# 포함하므로 시스템 ffmpeg는 설치하지 않는다 (이미지 크기 감소).
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# 비-root 사용자 (보안)
RUN useradd --create-home --uid 1000 --shell /bin/bash app

# 의존성 먼저 — 코드 변경 시 캐시 재사용
COPY requirements.txt .
RUN pip install --upgrade pip \
    && pip install -r requirements.txt

# 앱 코드 + 런타임 디렉터리
COPY --chown=app:app app/ ./app/
RUN mkdir -p /app/models /app/uploads \
    && chown -R app:app /app

USER app

EXPOSE 8000

# Container Manager가 헬스 상태를 추적할 수 있도록 내장 헬스체크
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request,sys; \
        sys.exit(0) if urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=3).status==200 else sys.exit(1)" \
        || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
