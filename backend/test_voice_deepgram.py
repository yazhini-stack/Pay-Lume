"""
Unit and integration tests for Deepgram Aura-2 Text-to-Speech service and API route.
All tests use mocked provider responses to ensure zero external API calls, zero quota consumption,
and zero requirement for real API keys during automated testing.
"""

import sys
import os
from unittest.mock import patch, AsyncMock
import httpx
from fastapi.testclient import TestClient

# Ensure backend root is in sys.path
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))

from app.main import app
from app.config import settings
from app.auth import AuthenticatedUser, get_current_user

client = TestClient(app)

# Test dummy user for bypassing external Supabase network verification in unit tests
mock_user = AuthenticatedUser(
    id="test-user-uuid-12345",
    email="tester@example.com",
    role="authenticated",
    user_metadata={"full_name": "Test User"}
)


def test_unauthenticated_speak_rejected():
    """Verify that POST /api/voice/speak rejects requests missing an Authorization header."""
    print("\n--- Test 1: Unauthenticated POST /api/voice/speak ---")
    response = client.post("/api/voice/speak", json={"text": "Hello world"})
    print(f"Status Code: {response.status_code}")
    print(f"Response: {response.json()}")
    assert response.status_code == 401, f"Expected 401, got {response.status_code}"
    assert "Missing Authorization header" in response.json()["detail"]
    print("PASS: Unauthenticated voice request correctly rejected with HTTP 401.")


def test_empty_text_rejected():
    """Verify that submitting empty text is rejected with HTTP 400 or HTTP 422."""
    print("\n--- Test 2: Empty text submission ---")
    app.dependency_overrides[get_current_user] = lambda: mock_user
    try:
        response = client.post(
            "/api/voice/speak",
            json={"text": "   "},
            headers={"Authorization": "Bearer mock-token"}
        )
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.json()}")
        assert response.status_code in (400, 422), f"Expected 400/422, got {response.status_code}"
        print("PASS: Empty text correctly rejected.")
    finally:
        app.dependency_overrides.clear()


def test_oversized_text_rejected():
    """Verify that text exceeding MAX_TTS_TEXT_LENGTH is rejected."""
    print("\n--- Test 3: Oversized text submission ---")
    app.dependency_overrides[get_current_user] = lambda: mock_user
    try:
        oversized = "A" * (settings.MAX_TTS_TEXT_LENGTH + 10)
        response = client.post(
            "/api/voice/speak",
            json={"text": oversized},
            headers={"Authorization": "Bearer mock-token"}
        )
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.json()}")
        assert response.status_code in (400, 422), f"Expected 400/422, got {response.status_code}"
        print("PASS: Oversized text correctly rejected.")
    finally:
        app.dependency_overrides.clear()


def test_missing_deepgram_api_key():
    """Verify that an unconfigured DEEPGRAM_API_KEY yields HTTP 503 Service Unavailable."""
    print("\n--- Test 4: Missing DEEPGRAM_API_KEY ---")
    app.dependency_overrides[get_current_user] = lambda: mock_user
    original_key = settings.DEEPGRAM_API_KEY
    settings.DEEPGRAM_API_KEY = ""
    try:
        response = client.post(
            "/api/voice/speak",
            json={"text": "Test speech synthesis."},
            headers={"Authorization": "Bearer mock-token"}
        )
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.json()}")
        assert response.status_code == 503
        assert "missing DEEPGRAM_API_KEY" in response.json()["detail"]
        print("PASS: Missing API key fails safely with HTTP 503.")
    finally:
        settings.DEEPGRAM_API_KEY = original_key
        app.dependency_overrides.clear()


def test_successful_speech_synthesis_with_aura2():
    """Verify successful MP3 synthesis with mocked Deepgram Aura-2 response."""
    print("\n--- Test 5: Successful synthesis with Deepgram Aura-2 ---")
    app.dependency_overrides[get_current_user] = lambda: mock_user
    original_key = settings.DEEPGRAM_API_KEY
    settings.DEEPGRAM_API_KEY = "mock-deepgram-key"

    mock_mp3_bytes = b"\xff\xfb\x90d\x00\x00\x00\x00MOCK_MP3_STREAM"

    try:
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_response = httpx.Response(
                status_code=200,
                content=mock_mp3_bytes,
                headers={"Content-Type": "audio/mpeg"},
                request=httpx.Request("POST", "https://api.in.deepgram.com/v1/speak")
            )
            mock_post.return_value = mock_response

            response = client.post(
                "/api/voice/speak",
                json={"text": "This message indicates an urgent electricity bill disconnection scam."},
                headers={"Authorization": "Bearer mock-token"}
            )

            print(f"Status Code: {response.status_code}")
            print(f"Content-Type: {response.headers.get('content-type')}")
            print(f"Audio Bytes Received: {len(response.content)}")

            assert response.status_code == 200
            assert "audio/mpeg" in response.headers.get("content-type", "")
            assert response.content == mock_mp3_bytes

            call_args = mock_post.call_args
            assert call_args is not None
            assert "aura-2-thalia-en" in str(call_args)
            assert "Token mock-deepgram-key" in str(call_args)
            print("PASS: Successful synthesis returned valid MP3 audio stream.")
    finally:
        settings.DEEPGRAM_API_KEY = original_key
        app.dependency_overrides.clear()


def test_deepgram_402_credits_exhausted():
    """Verify that HTTP 402 (insufficient credits) returns graceful HTTP 402."""
    print("\n--- Test 6: Deepgram 402 insufficient credits handling ---")
    app.dependency_overrides[get_current_user] = lambda: mock_user
    original_key = settings.DEEPGRAM_API_KEY
    settings.DEEPGRAM_API_KEY = "mock-deepgram-key"

    try:
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_response = httpx.Response(
                status_code=402,
                json={"err_code": "INSUFFICIENT_FUNDS", "err_msg": "Payment required to use Aura-2"},
                request=httpx.Request("POST", "https://api.in.deepgram.com/v1/speak")
            )
            mock_post.return_value = mock_response

            response = client.post(
                "/api/voice/speak",
                json={"text": "Synthesize this text"},
                headers={"Authorization": "Bearer mock-token"}
            )

            print(f"Status Code: {response.status_code}")
            print(f"Response: {response.json()}")
            assert response.status_code == 402
            assert "credits are exhausted" in response.json()["detail"].lower()
            print("PASS: HTTP 402 credit exhaustion mapped cleanly to graceful HTTP 402.")
    finally:
        settings.DEEPGRAM_API_KEY = original_key
        app.dependency_overrides.clear()


def test_deepgram_401_unauthorized():
    """Verify that HTTP 401 Unauthorized from Deepgram maps to HTTP 502 without leaking credentials."""
    print("\n--- Test 7: Deepgram 401 Unauthorized handling ---")
    app.dependency_overrides[get_current_user] = lambda: mock_user
    original_key = settings.DEEPGRAM_API_KEY
    settings.DEEPGRAM_API_KEY = "mock-invalid-key"

    try:
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_response = httpx.Response(
                status_code=401,
                json={"err_code": "INVALID_AUTH", "err_msg": "Invalid token mock-invalid-key"},
                request=httpx.Request("POST", "https://api.in.deepgram.com/v1/speak")
            )
            mock_post.return_value = mock_response

            response = client.post(
                "/api/voice/speak",
                json={"text": "Test speech synthesis text."},
                headers={"Authorization": "Bearer mock-token"}
            )

            print(f"Status Code: {response.status_code}")
            print(f"Response: {response.json()}")
            assert response.status_code == 502
            assert "mock-invalid-key" not in response.json()["detail"]
            assert "authentication error" in response.json()["detail"].lower()
            print("PASS: Deepgram 401 sanitized and mapped safely to HTTP 502.")
    finally:
        settings.DEEPGRAM_API_KEY = original_key
        app.dependency_overrides.clear()


def test_deepgram_429_rate_limit():
    """Verify that HTTP 429 Too Many Requests maps to HTTP 429."""
    print("\n--- Test 8: Deepgram 429 Rate Limit handling ---")
    app.dependency_overrides[get_current_user] = lambda: mock_user
    original_key = settings.DEEPGRAM_API_KEY
    settings.DEEPGRAM_API_KEY = "mock-deepgram-key"

    try:
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_response = httpx.Response(
                status_code=429,
                json={"err_code": "RATE_LIMIT_EXCEEDED", "err_msg": "Concurrency limit reached"},
                request=httpx.Request("POST", "https://api.in.deepgram.com/v1/speak")
            )
            mock_post.return_value = mock_response

            response = client.post(
                "/api/voice/speak",
                json={"text": "Test speech synthesis text."},
                headers={"Authorization": "Bearer mock-token"}
            )

            print(f"Status Code: {response.status_code}")
            print(f"Response: {response.json()}")
            assert response.status_code == 429
            assert "rate limit exceeded" in response.json()["detail"].lower()
            print("PASS: Deepgram 429 rate limit correctly mapped to HTTP 429.")
    finally:
        settings.DEEPGRAM_API_KEY = original_key
        app.dependency_overrides.clear()


def test_deepgram_timeout_handling():
    """Verify that network timeouts map cleanly to HTTP 504 Gateway Timeout."""
    print("\n--- Test 9: Provider timeout handling ---")
    app.dependency_overrides[get_current_user] = lambda: mock_user
    original_key = settings.DEEPGRAM_API_KEY
    settings.DEEPGRAM_API_KEY = "mock-deepgram-key"

    try:
        with patch("httpx.AsyncClient.post", side_effect=httpx.TimeoutException("Network timeout")):
            response = client.post(
                "/api/voice/speak",
                json={"text": "Test speech synthesis text."},
                headers={"Authorization": "Bearer mock-token"}
            )

            print(f"Status Code: {response.status_code}")
            print(f"Response: {response.json()}")
            assert response.status_code == 504
            assert "timed out" in response.json()["detail"].lower()
            print("PASS: Timeout correctly mapped to HTTP 504.")
    finally:
        settings.DEEPGRAM_API_KEY = original_key
        app.dependency_overrides.clear()


if __name__ == "__main__":
    try:
        test_unauthenticated_speak_rejected()
        test_empty_text_rejected()
        test_oversized_text_rejected()
        test_missing_deepgram_api_key()
        test_successful_speech_synthesis_with_aura2()
        test_deepgram_402_credits_exhausted()
        test_deepgram_401_unauthorized()
        test_deepgram_429_rate_limit()
        test_deepgram_timeout_handling()
        print("\n" + "=" * 55)
        print("ALL DEEPGRAM AURA-2 TTS TESTS PASSED SUCCESSFULLY!")
        print("=" * 55)
    except AssertionError as e:
        print(f"\nTEST FAILED: {e}")
        sys.exit(1)
    except Exception as e:
        print(f"\nUNEXPECTED TEST ERROR: {e}")
        sys.exit(1)
