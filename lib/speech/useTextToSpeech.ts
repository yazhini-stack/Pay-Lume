"use client";

import { useCallback, useEffect, useRef } from "react";
import { useSpeechStore } from "@/lib/stores/useSpeechStore";
import { apiClient } from "@/lib/api/client";
import { prepareSpeechText, formatMarkdownForSpeech, splitSpeechChunks } from "./speechFormatter";
import type { Message, StructuredAnswer } from "@/types/chat";

type SpeechInput = (Pick<Message, "content"> & { sections?: Partial<StructuredAnswer> }) | string;
type Session = {
  id: symbol;
  controller: AbortController;
  audio: HTMLAudioElement | null;
  url: string | null;
  utterance: SpeechSynthesisUtterance | null;
  started: boolean;
};

// All message rows, the composer and navigation control the same playback.
let current: Session | null = null;
const state = useSpeechStore.getState;
const update = useSpeechStore.setState;

function releaseAudio(s: Session) {
  if (s.audio) {
    s.audio.onplaying = s.audio.onended = s.audio.onerror = null;
    s.audio.pause();
    s.audio.removeAttribute("src");
    s.audio = null;
  }
  if (s.url) URL.revokeObjectURL(s.url);
  s.url = null;
}

function stop() {
  const s = current;
  current = null;
  if (s) {
    s.controller.abort();
    releaseAudio(s);
    if (s.utterance) window.speechSynthesis.cancel();
  }
  state().resetPlayback();
}

function fail(s: Session) {
  if (current !== s) return;
  const { activeMessageId } = state();
  stop();
  update({ activeMessageId, ttsError: "Voice playback failed. Please try again." });
}

function pause() {
  if (!current || state().playbackStatus !== "playing") return;
  if (current.utterance) window.speechSynthesis.pause();
  else current.audio?.pause();
  update({ playbackStatus: "paused" });
}

function resume() {
  const s = current;
  if (!s || state().playbackStatus !== "paused") return;
  if (s.utterance) {
    window.speechSynthesis.resume();
    update({ playbackStatus: "playing" });
  } else {
    s.audio?.play().catch(() => fail(s));
  }
}

function setSpeechRate(rate: number) {
  if (!Number.isFinite(rate)) return;
  const speed = Math.min(2, Math.max(0.5, rate));
  state().setSpeechRate(speed);
  if (current?.audio) current.audio.playbackRate = speed;
  // Browsers read the rate at the start of each utterance.
}

function browserPlayback(s: Session, chunks: string[], index = 0) {
  if (current !== s) return;
  if (index === chunks.length) return stop();
  try {
    const utterance = new SpeechSynthesisUtterance(chunks[index]);
    utterance.lang = "en-US";
    utterance.rate = state().speechRate;
    s.utterance = utterance;
    update({ playbackEngine: "browser", playbackStatus: "loading" });
    utterance.onstart = () => {
      if (current === s) update({ playbackStatus: "playing" });
    };
    utterance.onend = () => browserPlayback(s, chunks, index + 1);
    utterance.onerror = () => fail(s);
    window.speechSynthesis.speak(utterance);
  } catch {
    fail(s);
  }
}

function play(s: Session, chunks: string[]) {
  const { selectedVoice } = state();
  const fetchChunk = (index: number) =>
    apiClient.synthesizeSpeech(chunks[index], s.controller.signal, selectedVoice, 1)
      .catch(() => null);

  function unavailable() {
    if (current !== s) return;
    const played = s.started || (s.audio?.currentTime ?? 0) > 0;
    s.controller.abort();
    releaseAudio(s);
    if (played) return fail(s);
    browserPlayback(s, chunks);
  }

  async function next(index: number, pending: Promise<Blob | null>) {
    if (current !== s) return;
    update({ playbackStatus: "loading" });
    const blob = await pending;
    if (current !== s) return;
    if (!blob) return unavailable();
    try {
      const audio = new Audio();
      s.audio = audio;
      s.url = URL.createObjectURL(blob);
      let prefetched: Promise<Blob | null> | undefined;
      audio.onplaying = () => {
        if (current !== s || s.audio !== audio) return;
        s.started = true;
        update({ playbackStatus: "playing" });
        if (index + 1 < chunks.length) prefetched ??= fetchChunk(index + 1);
      };
      audio.onerror = unavailable;
      audio.onended = () => {
        if (current !== s || s.audio !== audio) return;
        s.started = true;
        releaseAudio(s);
        if (index + 1 === chunks.length) stop();
        else void next(index + 1, prefetched ?? fetchChunk(index + 1));
      };
      audio.src = s.url;
      audio.playbackRate = state().speechRate;
      await audio.play();
    } catch {
      if (current === s && !s.utterance) unavailable();
    }
  }

  if (typeof Audio === "undefined") browserPlayback(s, chunks);
  else void next(0, fetchChunk(0));
}

export function useTextToSpeech() {
  const sessionId = useRef<symbol | null>(null);
  const store = useSpeechStore();

  const speak = useCallback((messageId: string, input: SpeechInput) => {
    if (current && state().activeMessageId === messageId) {
      if (state().playbackStatus === "paused") resume();
      return;
    }
    stop();
    const text = typeof input === "string" ? formatMarkdownForSpeech(input) : prepareSpeechText(input);
    const chunks = splitSpeechChunks(text, 220);
    if (!chunks.length) return;
    sessionId.current = Symbol(messageId);
    current = {
      id: sessionId.current, controller: new AbortController(),
      audio: null, url: null, utterance: null, started: false
    };
    update({ activeMessageId: messageId, playbackEngine: "piper", playbackStatus: "loading" });
    play(current, chunks);
  }, []);

  useEffect(() => {
    state().setTtsSupported(typeof Audio !== "undefined" || "speechSynthesis" in window);
    return () => {
      if (current?.id === sessionId.current) stop();
    };
  }, []);

  return { ...store, speak, pause, resume, stop, setSpeechRate, resetPlayback: stop };
}
