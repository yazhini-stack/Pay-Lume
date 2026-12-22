import { create } from "zustand";

export type PlaybackStatus = "idle" | "loading" | "playing" | "paused";

interface SpeechState {
  // TTS State
  isTtsSupported: boolean;
  activeMessageId: string | null;
  playbackStatus: PlaybackStatus;
  speechRate: number;
  autoReadEnabled: boolean;
  playbackEngine: "piper" | "browser" | null;
  selectedVoice: string;
  ttsError: string | null;

  // STT State (Groq Whisper via MediaRecorder)
  isSttSupported: boolean;

  // Actions
  setActiveMessageId: (id: string | null) => void;
  setPlaybackStatus: (status: PlaybackStatus) => void;
  setSpeechRate: (rate: number) => void;
  setAutoReadEnabled: (enabled: boolean) => void;
  setTtsSupported: (supported: boolean) => void;
  setSttSupported: (supported: boolean) => void;
  setTtsError: (error: string | null) => void;
  resetPlayback: () => void;
}

export const useSpeechStore = create<SpeechState>((set) => ({
  isTtsSupported:
    typeof window !== "undefined" &&
    (typeof Audio !== "undefined" || "speechSynthesis" in window),
  activeMessageId: null,
  playbackStatus: "idle",
  speechRate: 1.0,
  autoReadEnabled: false,
  playbackEngine: null,
  selectedVoice: "en_US-ryan-medium",
  ttsError: null,

  isSttSupported:
    typeof window !== "undefined" &&
    Boolean(
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof MediaRecorder !== "undefined"
    ),

  setActiveMessageId: (id) => set({ activeMessageId: id }),
  setPlaybackStatus: (playbackStatus) => set({ playbackStatus }),
  setSpeechRate: (rate) => set({ speechRate: rate }),
  setAutoReadEnabled: (enabled) => set({ autoReadEnabled: enabled }),
  setTtsSupported: (supported) => set({ isTtsSupported: supported }),
  setSttSupported: (supported) => set({ isSttSupported: supported }),
  setTtsError: (error) => set({ ttsError: error }),
  resetPlayback: () =>
    set({
      activeMessageId: null,
      playbackStatus: "idle",
      playbackEngine: null,
      ttsError: null
    })
}));
