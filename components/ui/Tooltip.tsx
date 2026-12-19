"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  className?: string;
}

export function Tooltip({ content, children, side = "top", className }: TooltipProps) {
  const [isVisible, setIsVisible] = useState(false);

  const tooltipRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    if (!tooltip) return;

    const fitViewport = () => {
      tooltip.style.transform = "";
      const { clientWidth, clientHeight } = document.documentElement;
      const boundary = tooltip.closest("[data-tooltip-boundary]");
      const bounds = boundary?.getBoundingClientRect();
      const left = bounds?.left ?? 0;
      const top = bounds?.top ?? 0;
      const right = Math.min(clientWidth, left + (boundary?.clientWidth ?? clientWidth));
      const bottom = Math.min(clientHeight, top + (boundary?.clientHeight ?? clientHeight));
      if (boundary) tooltip.style.maxWidth = Math.max(0, right - left - 16) + "px";
      const rect = tooltip.getBoundingClientRect();
      const x = Math.max(left + 8 - rect.left, Math.min(0, right - 8 - rect.right));
      const y = Math.max(top + 8 - rect.top, Math.min(0, bottom - 8 - rect.bottom));
      tooltip.style.transform = "translate(" + x + "px, " + y + "px)";
    };

    fitViewport();
    window.addEventListener("resize", fitViewport);
    return () => window.removeEventListener("resize", fitViewport);
  }, [isVisible, content, side]);

  const positionStyles = {
    top: "bottom-full left-1/2 -translate-x-1/2 mb-2",
    bottom: "top-full left-1/2 -translate-x-1/2 mt-2",
    left: "right-full top-1/2 -translate-y-1/2 mr-2",
    right: "left-full top-1/2 -translate-y-1/2 ml-2"
  };

  return (
    <div 
      className="relative inline-flex"
      onMouseEnter={() => setIsVisible(true)}
      onMouseLeave={() => setIsVisible(false)}
      onFocus={() => setIsVisible(true)}
      onBlur={() => setIsVisible(false)}
    >
      {children}
      {isVisible && (
        <div
          ref={tooltipRef}
          role="tooltip"
          className={cn(
            "absolute z-50 w-max max-w-[calc(100vw-1rem)] [overflow-wrap:anywhere] rounded-xl bg-[#0e1c12] border border-emerald-500/25 px-2.5 py-1 text-xs text-emerald-200 shadow-xl pointer-events-none animate-in fade-in transition-opacity duration-150 backdrop-blur-md",
            positionStyles[side],
            className
          )}
        >
          {content}
        </div>
      )}
    </div>
  );
}
