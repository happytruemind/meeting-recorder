"""Meeting Recorder — FastAPI 백엔드.

음성 파일(또는 브라우저 녹음)을 받아 faster-whisper로 텍스트를 추출한다.
모델은 첫 요청 시 한 번만 로드(lazy)하여 메모리 사용을 줄인다.
"""
from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

# ─── 설정 (환경 변수 우선, 기본값은 DS220+ 친화적으로) ────────────────────────
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "base")
WHISPER_COMPUTE_TYPE = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")
DEFAULT_LANGUAGE = os.environ.get("DEFAULT_LANGUAGE", "ko")
WHISPER_DEVICE = os.environ.get("WHISPER_DEVICE", "cpu")

PROJECT_ROOT = Path(__file__).parent.parent
STATIC_DIR = Path(__file__).parent / "static"
UPLOADS_DIR = Path(os.environ.get("UPLOADS_DIR", str(PROJECT_ROOT / "uploads")))
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {
    ".mp3", ".wav", ".m4a", ".flac", ".ogg",
    ".webm", ".mp4", ".mpeg", ".mpga",
}

# ─── 앱 초기화 ────────────────────────────────────────────────────────────────
app = FastAPI(title="Meeting Recorder")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# Whisper 모델 — lazy 로딩
_whisper_model = None


def get_whisper_model():
    global _whisper_model
    if _whisper_model is None:
        from faster_whisper import WhisperModel
        _whisper_model = WhisperModel(
            WHISPER_MODEL,
            device=WHISPER_DEVICE,
            compute_type=WHISPER_COMPUTE_TYPE,
        )
    return _whisper_model


# ─── 엔드포인트 ──────────────────────────────────────────────────────────────
@app.get("/")
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
async def health() -> dict:
    return {
        "status": "ok",
        "model": WHISPER_MODEL,
        "compute_type": WHISPER_COMPUTE_TYPE,
        "device": WHISPER_DEVICE,
        "default_language": DEFAULT_LANGUAGE,
        "model_loaded": _whisper_model is not None,
    }


@app.post("/api/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: Optional[str] = Form(default=None),
) -> dict:
    """음성 파일을 받아 텍스트 스크립트로 변환한다.

    - file: 업로드된 음성/비디오 파일
    - language: ISO 639-1 코드 (ko, en, ja 등) 또는 'auto'. 없으면 기본값 사용.
    """
    if not file.filename:
        raise HTTPException(status_code=400, detail="파일명이 없습니다.")

    suffix = Path(file.filename).suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"지원하지 않는 형식: {suffix}. 허용: {sorted(ALLOWED_EXTENSIONS)}",
        )

    # 임시 파일에 저장
    with tempfile.NamedTemporaryFile(
        delete=False, suffix=suffix, dir=UPLOADS_DIR
    ) as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    try:
        model = get_whisper_model()
        lang = (language or DEFAULT_LANGUAGE).strip().lower()

        kwargs: dict = {"beam_size": 5}
        if lang and lang != "auto":
            kwargs["language"] = lang

        segments, info = model.transcribe(tmp_path, **kwargs)
        # segments는 generator라 리스트로 풀면서 텍스트 합치기
        seg_list = list(segments)
        transcript = " ".join(s.text.strip() for s in seg_list).strip()

        return {
            "transcript": transcript,
            "duration": round(info.duration, 2),
            "language": info.language,
            "language_probability": round(info.language_probability, 2),
            "segment_count": len(seg_list),
        }
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"변환 실패: {e}") from e
    finally:
        Path(tmp_path).unlink(missing_ok=True)
