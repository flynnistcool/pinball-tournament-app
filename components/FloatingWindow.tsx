"use client";

// 🪟 Schwebendes, verschiebbares Fenster (wie der Live-Ticker links) – z. B. 📍 Ortsinfo im Abenteuer.
// - Startposition: rechts im freien Raum neben dem Programm
// - an der Kopfzeile ziehen (Maus/Finger); Position + Größe merkt sich das Gerät (localStorage je storageKey)
// - Ecke unten rechts: Größe ändern · ▁ einklappen · ⬇ Leiste = zurück in die Seite (kleiner Knopf unten rechts holt es zurück)
// - Höhe passt sich dem Inhalt an, bis man sie selbst zieht
// - schmale Bildschirme (Handy, iPad hochkant) oder ausgeblendet: Inhalt steht wie gewohnt im Seitenfluss (fallback)

import { useEffect, useRef, useState, type ReactNode } from "react";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert (createPortal funktioniert trotzdem)
import { createPortal } from "react-dom";

/** 🎨 Farbe der Kopfzeile – jedes Fenster auf einen Blick erkennbar */
export type WindowAccent = "neutral" | "orange" | "amber" | "sky";
export const ACCENT_CLASSES: Record<WindowAccent, { frame: string; head: string }> = {
  neutral: { frame: "border-neutral-200", head: "border-neutral-200 bg-neutral-50" },
  orange: { frame: "border-orange-200", head: "border-orange-200 bg-orange-100 text-orange-950" },
  amber: { frame: "border-amber-300", head: "border-amber-300 bg-amber-100 text-amber-950" },
  sky: { frame: "border-sky-200", head: "border-sky-200 bg-sky-100 text-sky-950" },
};

type Box = { x: number; y: number; w: number; h: number | null; open: boolean; shown: boolean };

const NARROW = "(max-width: 1023px)";
const DEFAULT_W = 360;

function useNarrow(): boolean | null {
  const [narrow, setNarrow] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return narrow;
}

function loadBox(key: string, offsetX = 0): Box {
  const def: Box = { x: Math.max(0, window.innerWidth - DEFAULT_W - 12 - offsetX), y: 120, w: DEFAULT_W, h: null, open: true, shown: true };
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) return { ...def, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return def;
}

export default function FloatingWindow({
  storageKey,
  title,
  restoreLabel,
  children,
  fallback,
  hidden = false,
  onFloatingChange,
  defaultOffsetX = 0,
  restoreRight = 16,
  accent = "neutral",
  flatCards = false,
}: {
  storageKey: string;
  title: ReactNode;
  /** Text des Knopfs, der das ausgeblendete Fenster zurückholt */
  restoreLabel: string;
  /** Inhalt im Fenster */
  children: ReactNode;
  /** Darstellung im Seitenfluss (schmal oder ausgeblendet) */
  fallback: ReactNode;
  /** ganz ausblenden (z. B. während man in einer Ortskarte ist) */
  hidden?: boolean;
  /** meldet, ob der Inhalt gerade schwebt (true) oder im Seitenfluss steht (false) */
  onFloatingChange?: (floating: boolean) => void;
  /** Startposition weiter links (px) – damit mehrere Fenster nicht übereinander starten */
  defaultOffsetX?: number;
  /** Abstand des "Zurückholen"-Knopfs vom rechten Rand (px) – damit mehrere Knöpfe nicht übereinander liegen */
  restoreRight?: number;
  /** Farbe der Kopfzeile */
  accent?: WindowAccent;
  /** Karten im Fenster ohne eigenen Rahmen/Schatten (leicht getönte Fläche statt Rahmen im Rahmen) */
  flatCards?: boolean;
}) {
  const narrow = useNarrow();
  const [box, setBox] = useState<Box | null>(null);
  const boxRef = useRef<Box | null>(null);
  boxRef.current = box;
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const resizeRef = useRef<{ sx: number; sy: number; w: number; h: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hidden) return;
    // gespeicherte Position in den sichtbaren Bereich holen (auch beim Wieder-Einblenden: ein anderes Fenster
    // mit demselben storageKey – z. B. Raum-Info in der Ortskarte – kann sie inzwischen verschoben haben)
    const b = loadBox(storageKey, defaultOffsetX);
    const w = Math.min(b.w, Math.max(240, window.innerWidth - 24));
    const x = Math.min(Math.max(0, b.x), Math.max(0, window.innerWidth - Math.min(w, 200)));
    const y = Math.min(Math.max(0, b.y), Math.max(0, window.innerHeight - 60));
    setBox({ ...b, x, y, w });
  }, [storageKey, hidden]);

  const save = (b: Box) => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(b));
    } catch {
      /* ignore */
    }
  };
  const update = (patch: Partial<Box>, persist = true) =>
    setBox((cur) => {
      if (!cur) return cur;
      const next = { ...cur, ...patch };
      if (persist) save(next);
      return next;
    });

  // im Fenster halten (z. B. nach Drehen des Tablets)
  useEffect(() => {
    const clamp = () => {
      const b = boxRef.current;
      if (!b) return;
      const x = Math.min(Math.max(0, b.x), Math.max(0, window.innerWidth - 120));
      const y = Math.min(Math.max(0, b.y), Math.max(0, window.innerHeight - 48));
      if (x !== b.x || y !== b.y) update({ x, y });
    };
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onPointerDown(e: React.PointerEvent) {
    if (!box) return;
    if ((e.target as HTMLElement).closest("button")) return;
    dragRef.current = { dx: e.clientX - box.x, dy: e.clientY - box.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const x = Math.min(Math.max(0, e.clientX - d.dx), window.innerWidth - 120);
    const y = Math.min(Math.max(0, e.clientY - d.dy), window.innerHeight - 48);
    update({ x, y }, false);
  }
  function endPointer(e: React.PointerEvent, ref: { current: unknown }) {
    if (!ref.current) return;
    ref.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (boxRef.current) save(boxRef.current);
  }
  function onResizeDown(e: React.PointerEvent) {
    if (!box) return;
    e.stopPropagation();
    const h = panelRef.current?.offsetHeight ?? box.h ?? 300;
    resizeRef.current = { sx: e.clientX, sy: e.clientY, w: box.w, h };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onResizeMove(e: React.PointerEvent) {
    const r = resizeRef.current;
    const b = boxRef.current;
    if (!r || !b) return;
    const w = Math.round(Math.min(Math.max(240, r.w + e.clientX - r.sx), window.innerWidth - b.x - 4));
    const h = Math.round(Math.min(Math.max(120, r.h + e.clientY - r.sy), window.innerHeight - b.y - 4));
    update({ w, h }, false);
  }

  const floating = !hidden && narrow === false && !!box && box.shown;
  useEffect(() => {
    onFloatingChange?.(floating);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floating]);

  if (hidden) return null;
  // noch unbekannt / schmal → im Seitenfluss
  if (narrow !== false || !box) return <>{fallback}</>;

  if (!box.shown) {
    return (
      <>
        {fallback}
        {createPortal(
          <button
            type="button"
            onClick={() => update({ shown: true, open: true })}
            style={{ right: restoreRight }}
            className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+16px)] z-[60] rounded-full border bg-white px-3 py-2 text-sm font-semibold shadow-lg hover:bg-neutral-50"
            title="Als schwebendes Fenster einblenden"
          >
            {restoreLabel}
          </button>,
          document.body
        )}
      </>
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      className={"fixed z-[60] flex flex-col overflow-hidden rounded-2xl border bg-white/95 shadow-xl backdrop-blur " + ACCENT_CLASSES[accent].frame}
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.open && box.h != null ? box.h : undefined,
        maxWidth: "90vw",
        maxHeight: `calc(100vh - ${Math.round(box.y) + 8}px)`,
      }}
    >
      {/* Kopfzeile = Griff zum Verschieben */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e, dragRef)}
        onPointerCancel={(e) => endPointer(e, dragRef)}
        className={"flex cursor-move touch-none select-none items-center justify-between gap-2 border-b px-3 py-2 " + ACCENT_CLASSES[accent].head}
        title="Zum Verschieben ziehen"
      >
        <span className="min-w-0 truncate text-sm font-semibold">{title}</span>
        <span className="flex shrink-0 items-center gap-1">
          {box.h != null && box.open ? (
            <button
              type="button"
              onClick={() => update({ h: null })}
              className="rounded-md px-1.5 py-0.5 text-xs text-neutral-500 hover:bg-neutral-200"
              title="Höhe wieder automatisch an den Inhalt anpassen"
            >
              ↕ auto
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => update({ open: !box.open })}
            className="rounded-md px-1.5 py-0.5 text-xs text-neutral-500 hover:bg-neutral-200"
            title={box.open ? "Einklappen" : "Ausklappen"}
          >
            {box.open ? "▁" : "▢"}
          </button>
          <button
            type="button"
            onClick={() => update({ shown: false })}
            className="rounded-md px-1.5 py-0.5 text-xs text-neutral-500 hover:bg-neutral-200"
            title="Zurück in die Leiste – der Inhalt steht dann wieder auf der Seite (Knopf unten rechts holt das Fenster zurück)"
          >
            ⬇ Leiste
          </button>
        </span>
      </div>
      {box.open ? <div className={"min-h-0 flex-1 overflow-y-auto p-3" + (flatCards ? " pb-flat-cards" : "")}>{children}</div> : null}
      {/* ↘ Größe ändern (Maus UND Finger) */}
      {box.open ? (
        <div
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={(e) => endPointer(e, resizeRef)}
          onPointerCancel={(e) => endPointer(e, resizeRef)}
          className="absolute bottom-0 right-0 z-10 flex h-7 w-7 cursor-se-resize touch-none select-none items-end justify-end rounded-tl-lg bg-white p-1"
          title="Zum Vergrößern/Verkleinern ziehen"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" className="text-neutral-400" aria-hidden="true">
            <path d="M13 5 L5 13 M13 9 L9 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </div>
      ) : null}
    </div>,
    document.body
  );
}
