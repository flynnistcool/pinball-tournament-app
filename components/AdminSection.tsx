"use client";

// 🪗 Ziehharmonika-Oberpunkt (zuerst für den Admin-Tab): Kopfzeile mit Icon, Titel und kurzer Beschreibung,
// Inhalt nur, wenn aufgeklappt (wird erst dann geladen). Welcher Punkt offen ist, steuert der Aufrufer
// (useAccordion) – so ist immer nur einer offen.

import { useEffect, useState, type ReactNode } from "react";

/** Merkt sich den offenen Punkt pro Gerät (localStorage, fehlertolerant). */
export function useAccordion(storageKey: string): [string | null, (id: string) => void] {
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(storageKey);
      if (v) setOpenId(v);
    } catch {
      /* kein Speicher – egal */
    }
  }, [storageKey]);
  const toggle = (id: string) => {
    setOpenId((cur) => {
      const next = cur === id ? null : id;
      try {
        if (next) window.localStorage.setItem(storageKey, next);
        else window.localStorage.removeItem(storageKey);
      } catch {
        /* egal */
      }
      return next;
    });
  };
  return [openId, toggle];
}

export default function AdminSection({
  id,
  icon,
  title,
  hint,
  open,
  onToggle,
  children,
}: {
  id: string;
  icon: string;
  title: string;
  /** kurze Zeile, was drin ist */
  hint?: string;
  open: boolean;
  onToggle: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <div id={`admin-section-${id}`} className="overflow-hidden rounded-2xl border bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          onToggle(id);
          if (!open)
            setTimeout(
              () => document.getElementById(`admin-section-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }),
              60
            );
        }}
        className={"flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-neutral-50 " + (open ? "border-b bg-neutral-50" : "")}
      >
        <span className="text-2xl leading-none">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-neutral-900">{title}</span>
          {hint ? <span className="block truncate text-xs text-neutral-500">{hint}</span> : null}
        </span>
        <span className={"text-neutral-400 transition-transform " + (open ? "rotate-90" : "")}>▸</span>
      </button>
      {open ? <div className="p-4">{children}</div> : null}
    </div>
  );
}
