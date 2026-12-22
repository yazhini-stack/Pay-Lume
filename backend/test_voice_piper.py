"""Local voice tests. No Supabase or external speech requests."""
import io
import tempfile
import threading
import unittest
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.auth import AuthenticatedUser, get_current_user
from app.config import settings
from app.main import app
from app.services.piper_service import VOICE, piper_service


def duration(response):
    assert response.status_code == 200, response.text[:100]
    assert response.headers["content-type"] == "audio/wav"
    assert response.headers["X-TTS-Provider"] == "piper"
    with wave.open(io.BytesIO(response.content)) as wav:
        assert wav.getnchannels() == 1 and wav.getsampwidth() == 2
        assert wav.getnframes() > 0 and any(wav.readframes(wav.getnframes()))
        return wav.getnframes() / wav.getframerate()


class VoiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.__enter__()
        cls.addClassCleanup(cls.client.__exit__, None, None, None)

    def setUp(self):
        override = patch.dict(app.dependency_overrides, {
            get_current_user: lambda: AuthenticatedUser(id="test-user")
        })
        override.start()
        self.addCleanup(override.stop)

    def speak(self, **kwargs):
        return self.client.post("/api/voice/speak", json={"text": "Check the payment amount.", **kwargs})

    def test_authentication(self):
        del app.dependency_overrides[get_current_user]
        self.assertEqual(self.speak().status_code, 401)
        self.assertEqual(self.client.get("/api/voice/status").status_code, 401)

    def test_invalid(self):
        for payload in ({"text": ""}, {"text": " \x00\n"}, {"text": "a" * 4001},
                        {"speed": 0.4}, {"speed": 2.1}, {"voice": "../file"},
                        {"voice": "..\\file"}, {"voice": "unknown"}):
            with self.subTest(payload=payload):
                self.assertEqual(self.speak(**payload).status_code, 422)

    def test_missing_or_corrupt(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(settings, "PIPER_MODEL_DIR", Path(folder)):
            for corrupt in (False, True):
                if corrupt:
                    for suffix in (".onnx", ".onnx.json"):
                        (Path(folder) / (VOICE + suffix)).write_bytes(b"invalid")
                self.assertEqual(self.speak().status_code, 503)
                self.assertFalse(self.client.get("/api/voice/status").json()["available"])

    def test_offline_and_speed(self):
        text = "Verify the payment details before sending money. " * 3
        slow = duration(self.speak(text=text, voice=VOICE, speed=0.8))
        cached = piper_service._voice
        fast = duration(self.speak(text=text, speed=1.5))
        self.assertGreater(slow, fast)
        self.assertIs(cached, piper_service._voice)
        self.assertEqual(cached.session.get_session_options().intra_op_num_threads,
                         settings.PIPER_INTRA_OP_THREADS)
        status = self.client.get("/api/voice/status").json()
        self.assertEqual(status, dict(provider="piper", fallback="browser", available=True,
                                      default_voice=VOICE, active_voice=VOICE,
                                      speech_speed=1.0, voices=[VOICE]))

    def test_concurrent(self):
        original = piper_service._wav
        lock = threading.Lock()
        active = peak = 0

        def tracked(*args):
            nonlocal active, peak
            with lock:
                active += 1
                peak = max(peak, active)
            try:
                return original(*args)
            finally:
                with lock:
                    active -= 1

        with patch.object(piper_service, "_wav", tracked), ThreadPoolExecutor(3) as pool:
            futures = [pool.submit(self.speak) for _ in range(3)]
            for future in futures:
                duration(future.result(timeout=60))
        self.assertEqual(peak, 1)


if __name__ == "__main__":
    unittest.main()
