# Meeting Recorder

음성 파일(또는 마이크 녹음)에서 텍스트 스크립트를 추출하는 웹 애플리케이션. FastAPI + faster-whisper.

## 구조

```
app/
  main.py        FastAPI 진입점
  static/
    index.html   웹 UI (흑백 톤)
Dockerfile       컨테이너 빌드
docker-compose.yml  배포 구성
requirements.txt    Python 의존성
.env.example     환경 변수 예시 (.env로 복사해 사용)
```

## 로컬 개발

```powershell
# 가상 환경 생성 및 활성화
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# 의존성 설치
pip install -r requirements.txt

# 환경 변수 설정 (최초 1회)
Copy-Item .env.example .env

# 서버 실행
uvicorn app.main:app --reload --port 8000
```

브라우저에서 http://localhost:8000 접속.

## 배포

Synology DS220+ NAS의 Docker 환경에서 운영. 외부 nginx 컨테이너가 reverse proxy로 HTTPS 처리.

```bash
docker compose up -d --build
```
