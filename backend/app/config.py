import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env from backend root or parent if present
env_path = Path(__file__).resolve().parent.parent / ".env"
if env_path.exists():
    load_dotenv(dotenv_path=env_path)
else:
    load_dotenv()

class Settings:
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    SUPABASE_URL: str = os.getenv("SUPABASE_URL", "")
    SUPABASE_SERVICE_ROLE_KEY: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    FRONTEND_ORIGIN: str = os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")

    # Embedding model configuration
    EMBEDDING_MODEL: str = "models/gemini-embedding-2"
    EMBEDDING_DIMENSION: int = 1536

    # Generation model configuration (Primary + Resilient Fallback Cascade)
    GENERATION_MODEL: str = os.getenv("GENERATION_MODEL", "models/gemini-3.5-flash-lite")
    GENERATION_MODELS: list = [
        m.strip() for m in os.getenv(
            "GENERATION_MODELS",
            "models/gemini-3.5-flash-lite,models/gemini-3.1-flash-lite-preview,models/gemini-3-flash-preview"
        ).split(",") if m.strip()
    ]

    # Upload and network limits
    MAX_IMAGE_SIZE_BYTES: int = 10 * 1024 * 1024  # 10 MB
    MAX_URL_CONTENT_BYTES: int = 1 * 1024 * 1024   # 1 MB
    URL_REQUEST_TIMEOUT_SECONDS: float = 8.0

    # Groq Speech-to-Text Configuration (whisper-large-v3-turbo)
    GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "")
    GROQ_STT_MODEL: str = os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo")
    GROQ_REQUEST_TIMEOUT_SECONDS: float = float(os.getenv("GROQ_REQUEST_TIMEOUT_SECONDS", "30.0"))
    MAX_AUDIO_SIZE_BYTES: int = 15 * 1024 * 1024  # 15 MB audio recording limit

    # Offline speech synthesis
    TTS_PROVIDER = os.getenv("TTS_PROVIDER", "piper")
    TTS_FALLBACK = os.getenv("TTS_FALLBACK", "browser")
    PIPER_MODEL_DIR = env_path.parent / os.getenv("PIPER_MODEL_DIR", "models/piper")
    PIPER_DEFAULT_VOICE = os.getenv("PIPER_DEFAULT_VOICE", "en_US-ryan-medium")
    PIPER_SPEECH_SPEED = float(os.getenv("PIPER_SPEECH_SPEED", "1.0"))
    PIPER_MAX_CONCURRENT_REQUESTS = max(1, int(os.getenv("PIPER_MAX_CONCURRENT_REQUESTS", "1")))
    PIPER_INTRA_OP_THREADS = max(1, int(os.getenv("PIPER_INTRA_OP_THREADS", "2")))
    os.environ["OMP_NUM_THREADS"] = str(PIPER_INTRA_OP_THREADS)
    MAX_TTS_TEXT_LENGTH: int = int(os.getenv("MAX_TTS_TEXT_LENGTH", "4000"))

settings = Settings()

