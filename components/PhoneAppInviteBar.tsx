"use client";

// 📲 Erinnerung „App-Konto anlegen“ (Nutzer 2026-12-18): wer in der 📱 Begrüßungskarte „⏰ Später“ drückt, bekommt
// unten auf der Handy-Seite eine schmale Leiste – z. B. für die Turnierpause oder nach dem Turnier.
// Merkt sich je Turnier + Spieler im Gerät (localStorage). ✕ blendet sie für dieses Turnier aus.

import { useEffect, useState } from "react";

const key = (code: string, me: string) => `pb-appinvite:${code}:${me}`;
const EVT = "pb:appinvite";

/** Link zur Registrier-Seite mit vorausgefülltem Namen (app/register liest ?name=) */
export const registerHref = (name: string) => `/register?name=${encodeURIComponent(name)}`;

/** aus der Begrüßungskarte: Leiste einschalten */
export function remindAppInvite(code: string, me: string, name: string) {
  try {
    window.localStorage.setItem(key(code, me), JSON.stringify({ name }));
  } catch {
    /* privat-Modus */
  }
  window.dispatchEvent(new Event(EVT));
}

export default function PhoneAppInviteBar({ code, meId }: { code: string; meId: string }) {
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    const read = () => {
      try {
        const raw = window.localStorage.getItem(key(code, meId));
        const v = raw ? (JSON.parse(raw) as { name?: string; done?: boolean }) : null;
        setName(v && !v.done ? String(v.name ?? "") : null);
      } catch {
        setName(null);
      }
    };
    read();
    window.addEventListener(EVT, read);
    return () => window.removeEventListener(EVT, read);
  }, [code, meId]);

  if (name == null) return null;
  const hide = () => {
    try {
      window.localStorage.setItem(key(code, meId), JSON.stringify({ name, done: true }));
    } catch {
      /* privat-Modus */
    }
    setName(null);
  };
  return (
    <div className="mt-4 flex items-center gap-2 rounded-2xl bg-violet-50 px-3 py-2 ring-1 ring-violet-200">
      <span className="min-w-0 flex-1 text-xs text-violet-900">
        📲 <b>App-Konto anlegen</b> – Profil bearbeiten, alle Statistiken und vergangene Turniere ansehen.
      </span>
      <a href={registerHref(name)} target="_blank" rel="noopener" className="shrink-0 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white">
        Registrieren
      </a>
      <button type="button" onClick={hide} className="shrink-0 px-1 text-sm text-violet-400" aria-label="Ausblenden" title="Ausblenden">
        ✕
      </button>
    </div>
  );
}
