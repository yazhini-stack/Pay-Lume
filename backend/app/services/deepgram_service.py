import logging
from typing import Optional
import httpx
from fastapi import HTTPException, status
from app.config import settings

logger = logging.getLogger(__name__)


class DeepgramService:
    def __init__(self):
        self.timeout = settings.DEEPGRAM_REQUEST_TIMEOUT_SECONDS

    def _get_api_key(self) -> str:
        key = (settings.DEEPGRAM_API_KEY or "").strip()
        if not key:
            logger.error("DEEPGRAM_API_KEY is not configured in backend environment.")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Voice synthesis service is not configured on the server (missing DEEPGRAM_API_KEY)."
            )
        return key

    def _extract_safe_error_detail(self, response: httpx.Response) -> str:
        """
        Extracts a sanitized, safe explanation from a Deepgram error response.
        Never logs or exposes credentials, tokens, or raw private content.
        """
        safe_msg = ""
        try:
            data = response.json()
            if isinstance(data, dict):
                error_obj = data.get("error", {})
                if isinstance(error_obj, dict):
                    safe_msg = error_obj.get("message") or error_obj.get("code") or ""
                elif isinstance(error_obj, str):
                    safe_msg = error_obj
                elif "err_msg" in data:
                    safe_msg = str(data["err_msg"])
                elif "err_code" in data:
                    safe_msg = str(data["err_code"])
                elif "detail" in data:
                    safe_msg = str(data["detail"])
                elif "message" in data:
                    safe_msg = str(data["message"])
        except Exception:
            pass

        if not safe_msg:
            clean = response.text.replace("\n", " ").strip()
            safe_msg = clean[:120] if clean else "Unknown error from voice synthesis service."

        return safe_msg

    async def synthesize_speech(self, text: str) -> bytes:
        """
        Synthesizes spoken English audio from text using Deepgram Aura-2.
        Default Model: aura-2-thalia-en
        Encoding: mp3
        Endpoint: POST /v1/speak?model={model}&encoding=mp3
        """
        api_key = self._get_api_key()

        clean_text = (text or "").strip()
        if not clean_text:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Text for speech synthesis cannot be empty."
            )

        if len(clean_text) > settings.MAX_TTS_TEXT_LENGTH:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Text exceeds maximum allowable length of {settings.MAX_TTS_TEXT_LENGTH} characters."
            )

        base_url = (settings.DEEPGRAM_TTS_BASE_URL or "https://api.in.deepgram.com").rstrip("/")
        model = (settings.DEEPGRAM_TTS_MODEL or "aura-2-thalia-en").strip()

        url = f"{base_url}/v1/speak"
        params = {
            "model": model,
            "encoding": "mp3"
        }
        headers = {
            "Authorization": f"Token {api_key}",
            "Content-Type": "application/json"
        }
        payload = {
            "text": clean_text
        }

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(
                    url,
                    params=params,
                    headers=headers,
                    json=payload
                )

            # 1. Payment / Credit exhaustion (HTTP 402)
            if response.status_code == 402:
                safe_detail = self._extract_safe_error_detail(response)
                logger.warning(f"Deepgram Aura-2 credits exhausted or payment required (HTTP 402): {safe_detail}")
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail="Deepgram voice credits are exhausted. Voice playback is temporarily unavailable."
                )

            # 2. Authentication errors (HTTP 401 / 403)
            if response.status_code in (401, 403):
                logger.error(f"Deepgram API rejected request with HTTP {response.status_code} Unauthorized.")
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Deepgram voice synthesis authentication error."
                )

            # 3. Rate limits (HTTP 429)
            if response.status_code == 429:
                safe_detail = self._extract_safe_error_detail(response)
                logger.warning(f"Deepgram TTS rate limit reached: {safe_detail}")
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Deepgram voice synthesis rate limit exceeded. Please try again shortly."
                )

            # 4. Bad request (HTTP 400)
            if response.status_code == 400:
                safe_detail = self._extract_safe_error_detail(response)
                logger.warning(f"Deepgram TTS bad request: {safe_detail}")
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid text-to-speech request: {safe_detail}"
                )

            # 5. Other non-200 responses
            if response.status_code != 200:
                safe_detail = self._extract_safe_error_detail(response)
                logger.error(f"Deepgram TTS service error: HTTP {response.status_code} - {safe_detail}")
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Deepgram voice synthesis service error (HTTP {response.status_code})."
                )

            audio_content = response.content
            if not audio_content or len(audio_content) == 0:
                logger.error("Deepgram TTS returned an empty audio response.")
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Voice synthesis returned empty audio data."
                )

            return audio_content

        except HTTPException:
            raise
        except httpx.TimeoutException:
            logger.error("Timeout connecting to Deepgram Text-to-Speech API.")
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail="Voice synthesis request timed out."
            )
        except Exception as e:
            logger.error(f"Unexpected error communicating with Deepgram TTS: {e}", exc_info=True)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Network error communicating with Deepgram voice service."
            )


deepgram_service = DeepgramService()
