// Meeting Recorder — 프론트엔드 로직
// 파일 선택 / 마이크 녹음 → /api/transcribe 호출 → 스크립트 표시

const $ = (id) => document.getElementById(id);

const fileBtn       = $("fileBtn");
const fileInput     = $("fileInput");
const fileLabel     = $("fileLabel");
const recordBtn     = $("recordBtn");
const timerEl       = $("timer");
const langSelect    = $("langSelect");
const transcribeBtn = $("transcribeBtn");
const statusEl      = $("status");
const progressEl    = $("progress");
const transcriptEl  = $("transcript");
const metaEl        = $("meta");
const clearBtn      = $("clearBtn");
const copyBtn       = $("copyBtn");
const saveBtn       = $("saveBtn");

// 현재 변환에 사용할 파일/녹음 Blob
let currentFile = null;
let currentFilename = null;

// ── 파일 선택 ────────────────────────────────────────────────────────────────
fileBtn.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
  const f = fileInput.files[0];
  if (!f) return;
  currentFile = f;
  currentFilename = f.name;
  fileLabel.textContent = `${f.name} (${formatBytes(f.size)})`;
  setStatus("파일 준비됨. [변환 시작]을 누르세요.");
});

// ── 마이크 녹음 (MediaRecorder) ──────────────────────────────────────────────
let mediaRecorder = null;
let recordedChunks = [];
let recordStartTs = 0;
let timerInterval = null;

recordBtn.addEventListener("click", async () => {
  if (mediaRecorder && mediaRecorder.state === "recording") {
    mediaRecorder.stop();
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setError("이 브라우저는 마이크 녹음을 지원하지 않습니다. HTTPS(또는 localhost) 환경이 필요합니다.");
    return;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    setError(`마이크 접근 실패: ${err.message}`);
    return;
  }

  recordedChunks = [];
  const mimeType = pickSupportedMime();
  mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

  mediaRecorder.addEventListener("dataavailable", (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  });

  mediaRecorder.addEventListener("stop", () => {
    stream.getTracks().forEach((t) => t.stop());
    stopTimer();
    recordBtn.textContent = "● 녹음 시작";
    recordBtn.classList.remove("recording");

    const type = recordedChunks[0]?.type || "audio/webm";
    const ext  = mimeToExt(type);
    const blob = new Blob(recordedChunks, { type });
    const ts   = nowStamp();
    const name = `rec_${ts}.${ext}`;

    currentFile = new File([blob], name, { type });
    currentFilename = name;
    fileLabel.textContent = `${name} (${formatBytes(blob.size)})`;
    setStatus("녹음 완료. 변환을 시작합니다...");

    // 자동 변환
    transcribe();
  });

  mediaRecorder.start();
  recordBtn.textContent = "■ 녹음 중지";
  recordBtn.classList.add("recording");
  recordStartTs = Date.now();
  startTimer();
  setStatus("녹음 중... [녹음 중지]를 누르면 자동으로 변환됩니다.");
});

function startTimer() {
  tickTimer();
  timerInterval = setInterval(tickTimer, 250);
}
function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
  timerEl.textContent = "";
}
function tickTimer() {
  const sec = Math.floor((Date.now() - recordStartTs) / 1000);
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  timerEl.textContent = `● ${m}:${s}`;
}

function pickSupportedMime() {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const m of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  }
  return null;
}
function mimeToExt(mime) {
  if (mime.startsWith("audio/webm")) return "webm";
  if (mime.startsWith("audio/ogg"))  return "ogg";
  if (mime.startsWith("audio/mp4"))  return "m4a";
  return "webm";
}

// ── 변환 시작 ────────────────────────────────────────────────────────────────
transcribeBtn.addEventListener("click", () => transcribe());

async function transcribe() {
  if (!currentFile) {
    setError("먼저 파일을 선택하거나 녹음하세요.");
    return;
  }

  setBusy(true);
  setStatus("서버에 전송 중... (첫 변환은 모델 로딩 때문에 더 오래 걸립니다)");

  const form = new FormData();
  form.append("file", currentFile, currentFilename);
  form.append("language", langSelect.value);

  try {
    const resp = await fetch("/api/transcribe", { method: "POST", body: form });
    if (!resp.ok) {
      const detail = await resp.text();
      throw new Error(`${resp.status} — ${detail}`);
    }
    const data = await resp.json();
    transcriptEl.value = data.transcript || "";
    setStatus("변환 완료");
    metaEl.textContent =
      `길이 ${data.duration}s · 감지 언어 ${data.language} (${data.language_probability}) · 세그먼트 ${data.segment_count}개`;
  } catch (err) {
    setError(`변환 실패: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

// ── 텍스트 액션 ──────────────────────────────────────────────────────────────
clearBtn.addEventListener("click", () => {
  transcriptEl.value = "";
  metaEl.textContent = "";
  setStatus("스크립트를 비웠습니다");
});

copyBtn.addEventListener("click", async () => {
  const text = transcriptEl.value.trim();
  if (!text) { setStatus("복사할 내용이 없습니다"); return; }
  try {
    await navigator.clipboard.writeText(text);
    setStatus("클립보드에 복사되었습니다");
  } catch {
    transcriptEl.select();
    document.execCommand("copy");
    setStatus("클립보드에 복사되었습니다 (폴백)");
  }
});

saveBtn.addEventListener("click", () => {
  const text = transcriptEl.value.trim();
  if (!text) { setStatus("저장할 내용이 없습니다"); return; }
  const base = currentFilename ? currentFilename.replace(/\.[^.]+$/, "") : "transcript";
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url  = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${base}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus(`다운로드 시작: ${base}.txt (브라우저 다운로드 폴더 확인)`);
});

// ── 헬퍼 ─────────────────────────────────────────────────────────────────────
function setStatus(msg)  { statusEl.textContent = msg; statusEl.classList.add("muted"); statusEl.style.color = ""; }
function setError(msg)   { statusEl.textContent = msg; statusEl.style.color = "#b00020"; }
function setBusy(busy) {
  transcribeBtn.disabled = busy;
  recordBtn.disabled     = busy;
  fileBtn.disabled       = busy;
  progressEl.hidden      = !busy;
}
function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
function nowStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
