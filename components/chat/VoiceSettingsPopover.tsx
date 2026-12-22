"use client";

import React, { useState, useRef, useEffect } from "react";
import { useTextToSpeech } from "@/lib/speech/useTextToSpeech";
import { Volume2, Sliders, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

const SPEED_TICKS = [0.5, 1, 1.5, 2];

export function VoiceSettingsPopover() {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const { speechRate, setSpeechRate, isTtsSupported, playbackEngine } = useTextToSpeech();
  const browser = playbackEngine === "browser";
  const speedProgress = Math.min(100, Math.max(0, ((speechRate - 0.5) / 1.5) * 100));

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
          {browser ? "Browser" : "Piper"}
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
              <span>{browser ? "Browser" : "Piper"}</span>
            </div>
          </div>

          {/* Speech Rate Controls */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-100 text-xs">Playback Speed</span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-500/35 font-mono font-semibold text-emerald-300 text-[11px] tabular-nums">
                {Number(speechRate.toFixed(2))}x
              </span>
            </div>

            <div className="relative flex items-center h-8">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 h-2 rounded-full bg-[#0c261b] overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#17b27f] via-[#2fe09f] to-[#63f5be]"
                  style={{
                    width:
                      speedProgress >= 100
                        ? "100%"
                        : `calc(${speedProgress}% + ${10 - speedProgress * 0.2}px)`,
                  }}
                />
              </div>
              <input
                type="range"
                min="0.5"
                max="2"
                step="0.05"
                aria-label="Playback speed"
                aria-valuetext={speechRate + " times"}
                value={speechRate}
                onChange={(event) => setSpeechRate(event.target.valueAsNumber)}
                className="voice-speed-slider relative z-10 m-0"
              />
            </div>

            <div className="relative h-4">
              {SPEED_TICKS.map((tick, index) => {
                const isActive = Math.abs(speechRate - tick) < 0.001;
                const tickPercent = ((tick - 0.5) / 1.5) * 100;
                const positionStyle =
                  index === 0
                    ? { left: 0 }
                    : index === SPEED_TICKS.length - 1
                      ? { right: 0 }
                      : {
                          left: `calc(${tickPercent}% + ${10 - tickPercent * 0.2}px)`,
                          transform: "translateX(-50%)",
                        };

                return (
                  <button
                    key={tick}
                    type="button"
                    onClick={() => setSpeechRate(tick)}
                    style={positionStyle}
                    className={cn(
                      "absolute top-0 font-mono text-[11px] leading-none transition-colors cursor-pointer",
                      isActive
                        ? "text-emerald-300 font-semibold"
                        : "text-zinc-400 hover:text-emerald-200"
                    )}
                  >
                    {tick}x
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
