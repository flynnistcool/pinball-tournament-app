"use client";

// 📲 Feste Leiste „App-Konto anlegen“ unten auf der Handy-Seite (Nutzer 2026-12-18): immer, solange das Spielerprofil
// mit keinem App-Login verknüpft ist – z. B. für eine freie Minute im Turnier oder danach. Die 📱 Begrüßungskarte
// weist nur darauf hin (ohne Knöpfe). Daten: /api/public/me/app-invite, einmal beim Öffnen.

import { useEffect, useState } from "react";

/** Link zur Registrier-Seite mit vorausgefülltem Namen (app/register liest ?name=) */
export const registerHref = (name: string) => `/register?name=${encodeURIComponent(name)}`;

export default function PhoneAppInviteBar({ code, token }: { code: string; token: string }) {
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/public/me/app-invite?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (alive && j?.ok) setName(j.invite ? String(j.name ?? "") : null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [code, token]);

  if (name == null) return null;
  return (
    <div className="mt-4 rounded-2xl bg-violet-50 p-3 ring-1 ring-violet-200">
      <div className="text-sm font-bold">📲 Noch kein App-Konto?</div>
      <div className="mt-0.5 text-xs text-neutral-600">
        Registriere dich – dann wird dein Spielerprofil mit deinem Konto verknüpft. Du kannst dein Profil bearbeiten, alle
        Statistiken einsehen und vergangene Turniere jederzeit anschauen.
      </div>
      <a
        href={registerHref(name)}
        target="_blank"
        rel="noopener"
        className="mt-2 inline-block rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white"
      >
        Jetzt registrieren
      </a>
    </div>
  );
}
