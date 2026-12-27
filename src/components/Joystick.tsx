import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Translations } from "../i18n";

interface JoystickVector {
  bearingDeg: number; // 0 = North, 90 = East
  magnitude: number;  // 0..1
}

interface JoystickProps {
  enabled: boolean;
  t: Translations;
  onVectorChange: (vec: JoystickVector) => void;
}

export const Joystick: React.FC<JoystickProps> = ({ enabled, t, onVectorChange }) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const keysPressed = useRef<Set<string>>(new Set());
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [activeBearing, setActiveBearing] = useState<number | null>(null);

  const MAX_RADIUS = 40;

  const emitFromXY = useCallback(
    (dx: number, dy: number) => {
      const dist = Math.hypot(dx, dy);
      if (dist < 2) {
        setKnobOffset({ x: 0, y: 0 });
        setActiveBearing(null);
        onVectorChange({ bearingDeg: 0, magnitude: 0 });
        return;
      }

      const clampedDist = Math.min(MAX_RADIUS, dist);
      const nx = (dx / dist) * clampedDist;
      const ny = (dy / dist) * clampedDist;
      setKnobOffset({ x: nx, y: ny });

      const rad = Math.atan2(nx, -ny);
      const deg = ((rad * 180) / Math.PI + 360) % 360;
      const mag = clampedDist / MAX_RADIUS;

      setActiveBearing(Math.round(deg));
      onVectorChange({ bearingDeg: deg, magnitude: mag });
    },
    [onVectorChange]
  );

  const handlePointerEvent = useCallback(
    (clientX: number, clientY: number) => {
      if (!padRef.current || !enabled) return;
      const rect = padRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      emitFromXY(clientX - cx, clientY - cy);
    },
    [emitFromXY, enabled]
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      handlePointerEvent(e.clientX, e.clientY);
    };
    const onUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      emitFromXY(0, 0);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [emitFromXY, handlePointerEvent]);

  // Keyboard support: WASD + Arrow keys
  useEffect(() => {
    if (!enabled) {
      keysPressed.current.clear();
      emitFromXY(0, 0);
      return;
    }

    const updateFromKeys = () => {
      const k = keysPressed.current;
      let dx = 0;
      let dy = 0;
      if (k.has("w") || k.has("arrowup")) dy -= 1;
      if (k.has("s") || k.has("arrowdown")) dy += 1;
      if (k.has("a") || k.has("arrowleft")) dx -= 1;
      if (k.has("d") || k.has("arrowright")) dx += 1;
      emitFromXY(dx * MAX_RADIUS, dy * MAX_RADIUS);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      const key = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
        e.preventDefault();
        keysPressed.current.add(key);
        updateFromKeys();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (keysPressed.current.delete(key)) {
        updateFromKeys();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [emitFromXY, enabled]);

  return (
    <div className="flex flex-col items-center gap-2.5 py-2">
      <div
        ref={padRef}
        role="group"
        aria-label={t.joystickTitle}
        onPointerDown={(e) => {
          if (!enabled) return;
          draggingRef.current = true;
          handlePointerEvent(e.clientX, e.clientY);
        }}
        className={`relative flex h-32 w-32 items-center justify-center rounded-full border border-zinc-300 bg-zinc-100 shadow-inner transition dark:border-zinc-700 dark:bg-zinc-800/90 ${
          enabled ? "cursor-grab active:cursor-grabbing" : "cursor-not-allowed opacity-50"
        }`}
      >
        <span className="pointer-events-none absolute top-2 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
          {t.cardinalN}
        </span>
        <span className="pointer-events-none absolute bottom-2 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
          {t.cardinalS}
        </span>
        <span className="pointer-events-none absolute left-2.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
          {t.cardinalW}
        </span>
        <span className="pointer-events-none absolute right-2.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
          {t.cardinalE}
        </span>

        <div className="pointer-events-none h-14 w-14 rounded-full border border-dashed border-zinc-300 dark:border-zinc-600" />

        <div
          style={{
            transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
          }}
          className={`pointer-events-none absolute h-10 w-10 rounded-full border shadow-md transition-transform duration-75 ${
            activeBearing !== null
              ? "border-blue-700 bg-[#007AFF]"
              : "border-zinc-300 bg-white dark:border-zinc-500 dark:bg-zinc-200"
          }`}
        />
      </div>

      <div className="text-center text-xs text-zinc-500 dark:text-zinc-400">
        {activeBearing !== null ? (
          <span className="font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
            {t.joystickMoving}: {activeBearing}°
          </span>
        ) : (
          <span>{t.joystickHint}</span>
        )}
      </div>
    </div>
  );
};
