"use client";

// Kleines Auswahl-Fenster mit mehreren klaren Knöpfen (statt window.confirm mit OK/Abbrechen).
// Nutzung: const [ask, dialog] = useChoiceDialog(); … const v = await ask({ title, text, choices }); … {dialog}

import { useCallback, useRef, useState, type ReactNode } from "react";

export type Choice<T extends string> = {
  value: T;
  label: string;
  hint?: string;
  tone?: "primary" | "secondary" | "cancel";
};

type Request<T extends string> = {
  title: string;
  text?: string;
  choices: Choice<T>[];
};

const toneClass: Record<NonNullable<Choice<string>["tone"]>, string> = {
  primary: "border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700",
  secondary: "border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100",
  cancel: "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50",
};

/** Gibt eine ask-Funktion (Promise mit dem gewählten Wert, null = geschlossen) und das Fenster zum Rendern zurück. */
export function useChoiceDialog(): [<T extends string>(req: Request<T>) => Promise<T | null>, ReactNode] {
  const [req, setReq] = useState<Request<string> | null>(null);
  const resolveRef = useRef<((v: string | null) => void) | null>(null);

  const ask = useCallback(<T extends string>(r: Request<T>) => {
    return new Promise<T | null>((resolve) => {
      resolveRef.current = resolve as (v: string | null) => void;
      setReq(r as Request<string>);
    });
  }, []);

  const finish = (v: string | null) => {
    const res = resolveRef.current;
    resolveRef.current = null;
    setReq(null);
    res?.(v);
  };

  const dialog = req ? (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4" onClick={() => finish(null)}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="text-lg font-bold text-neutral-900">{req.title}</div>
        {req.text ? <div className="mt-2 whitespace-pre-line text-sm text-neutral-600">{req.text}</div> : null}
        <div className="mt-4 flex flex-col gap-2">
          {req.choices.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => finish(c.value)}
              className={"rounded-xl border-2 px-4 py-2.5 text-left font-semibold " + toneClass[c.tone ?? "secondary"]}
            >
              <div>{c.label}</div>
              {c.hint ? <div className="text-xs font-normal opacity-80">{c.hint}</div> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  ) : null;

  return [ask, dialog];
}
