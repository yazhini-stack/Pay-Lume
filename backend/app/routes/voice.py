import logging
from typing import Optional
from fastapi import APIRouter, File, UploadFile, HTTPException, status, Depends, Response
from pydantic import BaseModel, Field
from app.config import settings
from app.auth import get_current_user, AuthenticatedUser
from app.services.groq_service import groq_service
from app.services.piper_service import piper_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/voice", tags=["Voice"])


class TranscribeResponse(BaseModel):
    text: str = Field(..., description="Transcribed speech text")


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=settings.MAX_TTS_TEXT_LENGTH, description="Assistant response text to synthesize")
    voice: Optional[str] = Field(None, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    speed: Optional[float] = Field(None, ge=0.5, le=2.0, allow_inf_nan=False)


@router.post("/transcribe", response_model=TranscribeResponse)
async def transcribe_voice(
    file: UploadFile = File(..., description="Recorded audio file (WebM, WAV, MP4, etc.)"),
    current_user: AuthenticatedUser = Depends(get_current_user)
):
    """
    Transcribes uploaded microphone audio into text using Groq Whisper STT (whisper-large-v3-turbo).
    Protected endpoint: requires valid Supabase authentication.
    """
    if not file or not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No audio file provided."
        )

    try:
        audio_bytes = await file.read()
    except Exception as e:
        logger.error(f"Failed to read uploaded audio file: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not read uploaded audio recording."
        )

    if not audio_bytes or len(audio_bytes) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded audio recording is empty."
        )

    if len(audio_bytes) > settings.MAX_AUDIO_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Audio file exceeds maximum allowed size ({settings.MAX_AUDIO_SIZE_BYTES // (1024 * 1024)} MB)."
        )

    content_type = file.content_type or "audio/webm"
    transcription = await groq_service.transcribe_audio(
        file_bytes=audio_bytes,
        filename=file.filename,
        content_type=content_type
    )

    logger.info(f"User {current_user.id} transcribed {len(audio_bytes)} bytes of audio ({len(transcription)} chars).")
    return TranscribeResponse(text=transcription)


@router.post("/speak")
async def speak_text(
    request: SynthesizeRequest,
    current_user: AuthenticatedUser = Depends(get_current_user)
):
    audio = await piper_service.synthesize(request.text, request.voice, request.speed)
    return Response(audio, media_type="audio/wav", headers={
        "X-TTS-Provider": "piper", "Cache-Control": "no-store"
    })


@router.get("/status")
async def voice_status(current_user: AuthenticatedUser = Depends(get_current_user)):
    return await piper_service.status()
