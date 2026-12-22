"""Offline, CPU-only synthesis using the pinned Ryan Medium voice."""
import asyncio
import hashlib
import io
import logging
import re
import textwrap
import threading
import wave
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException

from app.config import settings

logger = logging.getLogger(__name__)
VOICE = "en_US-ryan-medium"
MODEL_SHA = "33b53106e049f68a51f014e4fa10bf5a04e0f7d6668692dc05228cc4554c1d71"
CONFIG_SHA = "d29061675e660113d51f81650e922134d94cab750271f9ce2bcb05121f925a60"


@lru_cache(maxsize=4)
def _digest(path: Path, size: int, modified_ns: int) -> str:
    # Size and timestamp invalidate the cached checksum after file replacement.
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _verified_model():
    if settings.TTS_PROVIDER != "piper" or settings.PIPER_DEFAULT_VOICE != VOICE:
        return None
    root = Path(settings.PIPER_MODEL_DIR)
    model = root / f"{VOICE}.onnx"
    try:
        for path, expected in ((model, MODEL_SHA), (model.with_suffix(".onnx.json"), CONFIG_SHA)):
            stat = path.stat()
            if path.is_symlink() or _digest(path, stat.st_size, stat.st_mtime_ns) != expected:
                return None
    except OSError:
        return None
    return model


class PiperService:
    def __init__(self):
        self._slots = asyncio.Semaphore(settings.PIPER_MAX_CONCURRENT_REQUESTS)
        self._load_lock = threading.Lock()
        self._voice = None

    def _load(self):
        with self._load_lock:
            path = _verified_model()
            if not path:
                raise HTTPException(503, "Piper voice is missing or invalid.")
            if self._voice is None:
                import onnxruntime as ort
                try:
                    from piper_tts import PiperVoice
                except ImportError:  # Piper 1.3
                    from piper import PiperVoice

                voice = PiperVoice.load(path, use_cuda=False)
                # Piper's loader doesn't accept SessionOptions. Replace its default
                # session once, releasing it before allocating the bounded session.
                options = ort.SessionOptions()
                options.intra_op_num_threads = settings.PIPER_INTRA_OP_THREADS
                options.inter_op_num_threads = 1
                del voice.session
                voice.session = ort.InferenceSession(
                    str(path), sess_options=options, providers=["CPUExecutionProvider"]
                )
                self._voice = voice
            return self._voice

    async def status(self):
        available = bool(await asyncio.to_thread(_verified_model))
        return {
            "provider": settings.TTS_PROVIDER,
            "fallback": settings.TTS_FALLBACK,
            "available": available,
            "default_voice": settings.PIPER_DEFAULT_VOICE,
            "active_voice": VOICE if available and self._voice is not None else None,
            "speech_speed": settings.PIPER_SPEECH_SPEED,
            "voices": [VOICE] if available else [],
        }

    def _wav(self, text, speed):
        voice = self._load()
        try:
            from piper_tts import SynthesisConfig
        except ImportError:
            from piper import SynthesisConfig

        config = SynthesisConfig(length_scale=1.0 / speed, normalize_audio=True)
        output = io.BytesIO()
        with wave.open(output, "wb") as wav:
            # Bound inference memory even for an unpunctuated direct API request.
            for i, part in enumerate(textwrap.wrap(text, width=max(50, int(100 * min(speed, 1))))):
                voice.synthesize_wav(part, wav, syn_config=config, set_wav_format=i == 0)
        if output.tell() <= 44:
            raise HTTPException(422, "Text contains no pronounceable speech.")
        return output.getvalue()

    async def synthesize(self, text, voice=None, speed=None):
        if voice is not None and voice != VOICE:
            raise HTTPException(422, "Unsupported voice.")
        speed = settings.PIPER_SPEECH_SPEED if speed is None else speed
        if not 0.5 <= speed <= 2 or len(text) > settings.MAX_TTS_TEXT_LENGTH:
            raise HTTPException(422, "Invalid speech speed or text length.")
        text = re.sub(r"[\x00-\x1f\x7f-\x9f]", " ", text).strip()
        if not text:
            raise HTTPException(422, "Speech text is empty.")

        async with self._slots:
            task = asyncio.create_task(asyncio.to_thread(self._wav, text, speed))
            try:
                return await asyncio.shield(task)
            except asyncio.CancelledError:
                # Cancelling the HTTP request does not stop a native ONNX call.
                await asyncio.gather(task, return_exceptions=True)
                raise
            except HTTPException:
                raise
            except Exception as exc:
                logger.error("Piper unavailable (%s)", type(exc).__name__)
                raise HTTPException(503, "Offline speech synthesis unavailable.") from exc


piper_service = PiperService()
