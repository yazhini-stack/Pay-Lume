"use client";

import React, { useState, useRef, useEffect } from "react";
import { useSpeechStore } from "@/lib/stores/useSpeechStore";
import { useTextToSpeech } from "@/lib/speech/useTextToSpeech";
import { Volume2, Sliders, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export function VoiceSettingsPopover() {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const {
    speechRate,
    setSpeechRate
  } = useSpeechStore();

  const { isTtsSupported } = useTextToSpeech();

  // Close when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  if (!isTtsSupported) {
    return null;
  }

  const rates = [0.8, 1.0, 1.25, 1.5];

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "chat-touch flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors",
          "bg-emerald-950/60 border-emerald-500/25 text-emerald-300 hover:bg-emerald-900/60 hover:border-emerald-400/40"
        )}
        title="Voice & Speech Settings"
        aria-label="Voice & Speech Settings"
        aria-expanded={isOpen}
      >
        <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
        <span className="hidden sm:inline">Voice</span>
        <span className="px-1.5 py-0.2 text-[9px] font-mono uppercase rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
          Aura-2
        </span>
      </button>

      {isOpen && (
        <div className="voice-menu overflow-y-auto overscroll-contain fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-80 max-w-sm mx-auto sm:mx-0 p-3.5 sm:p-4 rounded-3xl bg-[#09140d]/95 border border-emerald-500/30 shadow-2xl backdrop-blur-2xl z-50 text-xs space-y-4 animate-in fade-in duration-150">
          {/* Header */}
          <div className="flex items-center justify-between pb-2 border-b border-emerald-500/15">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-emerald-400" />
              <span className="font-semibold text-emerald-100">Voice Settings</span>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-emerald-400/80 font-mono">
              <Sparkles className="h-3 w-3 text-emerald-400" />
              <span>Deepgram Aura-2</span>
            </div>
          </div>

          {/* Speech Provider Card */}
          <div className="p-3 rounded-2xl bg-black/40 border border-emerald-500/20 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-emerald-200 text-[11px]">Speech Provider</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 font-medium">
                aura-2-thalia-en
              </span>
            </div>
            <p className="text-[11px] text-zinc-300 font-medium">
              Deepgram Aura-2 (Thalia)
            </p>
            <p className="text-[10px] text-zinc-400 leading-relaxed">
              Natural-sounding English voice synthesis. Audio is generated on-demand when clicking play on assistant responses.
            </p>
          </div>

          {/* Speech Rate Controls */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-zinc-300 text-[11px]">Playback Speed</span>
              <span className="font-mono text-emerald-400 text-[11px]">{speechRate}x</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {rates.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setSpeechRate(rate)}
                  className={cn(
                    "chat-touch py-1.5 rounded-xl border text-center font-mono text-[11px] transition-all",
                    speechRate === rate
                      ? "bg-emerald-900/70 border-emerald-400/60 text-emerald-200 font-bold shadow-sm"
                      : "bg-black/30 border-emerald-500/15 text-zinc-400 hover:text-zinc-200 hover:bg-emerald-950/40"
                  )}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
