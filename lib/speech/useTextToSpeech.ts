"use client";

import { useRef, useCallback, useEffect } from "react";
import { useSpeechStore } from "@/lib/stores/useSpeechStore";
import { apiClient } from "@/lib/api/client";
import { prepareSpeechText, formatMarkdownForSpeech } from "./speechFormatter";
import { Message, StructuredAnswer } from "@/types/chat";

export function useTextToSpeech() {
  const {
    isTtsSupported,
    activeMessageId,
    playbackStatus,
    speechRate,
    autoReadEnabled,
    playbackEngine,
    ttsError,
    setActiveMessageId,
    setPlaybackStatus,
    setSpeechRate,
    setAutoReadEnabled,
    setTtsSupported,
    setTtsError,
    resetPlayback
  } = useSpeechStore();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentObjectUrlRef = useRef<string | null>(null);
  const currentMessageIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isLoadingRef = useRef<boolean>(false);

  // Revoke any temporary object URL and release audio resources
  const cleanupAudio = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    if (audioRef.current) {
      audioRef.current.onplay = null;
      audioRef.current.onpause = null;
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }

    if (currentObjectUrlRef.current) {
      URL.revokeObjectURL(currentObjectUrlRef.current);
      currentObjectUrlRef.current = null;
    }

    isLoadingRef.current = false;
    currentMessageIdRef.current = null;
  }, []);

  // Stop active speech and reset store
  const stop = useCallback(() => {
    cleanupAudio();
    resetPlayback();
  }, [cleanupAudio, resetPlayback]);

  // Pause playback
  const pause = useCallback(() => {
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setPlaybackStatus("paused");
    }
  }, [setPlaybackStatus]);

  // Resume paused playback
  const resume = useCallback(() => {
    if (audioRef.current && audioRef.current.paused) {
      audioRef.current.play().then(() => {
        setPlaybackStatus("playing");
      }).catch((e) => {
        console.warn("Could not resume audio playback:", e);
        setTtsError("Audio playback failed.");
        resetPlayback();
      });
    }
  }, [setPlaybackStatus, setTtsError, resetPlayback]);

  // Main speak function using Deepgram Aura-2
  const speak = useCallback(
    async (
      messageId: string,
      messageOrText: (Pick<Message, "content"> & { sections?: Partial<StructuredAnswer> }) | string
    ) => {
      // 1. Prevent duplicate requests while loading the same message
      if (isLoadingRef.current && currentMessageIdRef.current === messageId) {
        return;
      }

      // 2. If this message is already paused, simply resume it without re-fetching
      if (
        currentMessageIdRef.current === messageId &&
        audioRef.current &&
        audioRef.current.paused &&
        playbackStatus === "paused"
      ) {
        resume();
        return;
      }

      // 3. Stop and clean up any ongoing playback or pending fetch
      cleanupAudio();

      // 4. Format speech text
      let spokenText = "";
      if (typeof messageOrText === "string") {
        spokenText = formatMarkdownForSpeech(messageOrText);
      } else {
        spokenText = prepareSpeechText(messageOrText);
      }

      spokenText = spokenText.trim();
      if (!spokenText) {
        resetPlayback();
        return;
      }

      // Limit length to protect usage and respect API bounds
      if (spokenText.length > 3800) {
        spokenText = spokenText.slice(0, 3800) + "...";
      }

      currentMessageIdRef.current = messageId;
      setActiveMessageId(messageId);
      setPlaybackStatus("loading");
      setTtsError(null);
      isLoadingRef.current = true;

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      try {
        const audioBlob = await apiClient.synthesizeSpeech(spokenText, abortController.signal);

        // If message target changed or request was aborted during fetch, exit cleanly
        if (currentMessageIdRef.current !== messageId || abortController.signal.aborted) {
          return;
        }

        const objectUrl = URL.createObjectURL(audioBlob);
        currentObjectUrlRef.current = objectUrl;

        const audio = new Audio(objectUrl);
        audio.playbackRate = speechRate;
        audioRef.current = audio;

        audio.onplay = () => {
          if (currentMessageIdRef.current === messageId) {
            setActiveMessageId(messageId);
            setPlaybackStatus("playing");
          }
        };

        audio.onpause = () => {
          if (currentMessageIdRef.current === messageId && !audio.ended) {
            setPlaybackStatus("paused");
          }
        };

        audio.onended = () => {
          if (currentMessageIdRef.current === messageId) {
            if (currentObjectUrlRef.current) {
              URL.revokeObjectURL(currentObjectUrlRef.current);
              currentObjectUrlRef.current = null;
            }
            currentMessageIdRef.current = null;
            resetPlayback();
          }
        };

        audio.onerror = () => {
          if (currentMessageIdRef.current === messageId) {
            if (currentObjectUrlRef.current) {
              URL.revokeObjectURL(currentObjectUrlRef.current);
              currentObjectUrlRef.current = null;
            }
            currentMessageIdRef.current = null;
            setTtsError("Audio playback failed.");
            resetPlayback();
          }
        };

        await audio.play();
      } catch (err: unknown) {
        const isAbort = (err as { name?: string })?.name === "AbortError";
        if (isAbort || currentMessageIdRef.current !== messageId) {
          return;
        }

        const errorMessage =
          err instanceof Error
            ? err.message
            : "Voice playback is temporarily unavailable.";

        setTtsError(errorMessage);
        setPlaybackStatus("idle");
        currentMessageIdRef.current = null;
      } finally {
        isLoadingRef.current = false;
        abortControllerRef.current = null;
      }
    },
    [
      cleanupAudio,
      resume,
      playbackStatus,
      resetPlayback,
      setActiveMessageId,
      setPlaybackStatus,
      setTtsError,
      speechRate
    ]
  );

  // Dynamic speech rate update
  const handleSetSpeechRate = useCallback(
    (rate: number) => {
      setSpeechRate(rate);
      if (audioRef.current) {
        audioRef.current.playbackRate = rate;
      }
    },
    [setSpeechRate]
  );

  // Initialize and check audio support on mount
  useEffect(() => {
    const supported = typeof window !== "undefined" && typeof Audio !== "undefined";
    setTtsSupported(supported);
  }, [setTtsSupported]);

  // Clean up all audio on unmount
  useEffect(() => {
    return () => {
      cleanupAudio();
    };
  }, [cleanupAudio]);

  return {
    isTtsSupported,
    activeMessageId,
    playbackStatus,
    speechRate,
    autoReadEnabled,
    playbackEngine,
    ttsError,
    speak,
    pause,
    resume,
    stop,
    setSpeechRate: handleSetSpeechRate,
    setAutoReadEnabled,
    resetPlayback
  };
}
