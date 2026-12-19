"use client";

// 📲 Feste Leiste „App-Konto anlegen“ unten auf der Handy-Seite (Nutzer 2026-12-18): immer, solange das Spielerprofil
// mit keinem App-Login verknüpft ist – z. B. für eine freie Minute im Turnier oder danach. Die 📱 Begrüßungskarte
// weist nur darauf hin (ohne Knöpfe). Daten: /api/public/me/app-invite, beim Öffnen + beim Zurückkehren (höchstens 1×/Min.).

import { useEffect, useRef, useState } from "react";
import { isRegisteredHere } from "@/lib/phoneReturn";

/** Link zur Registrier-Seite mit vorausgefülltem Namen (app/register liest ?name=) und
 *  ↩️ Rücksprung zur eigenen Handy-Seite (?back=, siehe lib/phoneReturn.ts) */
export const registerHref = (name: string, back?: string) =>
  `/register?name=${encodeURIComponent(name)}${back ? `&back=${encodeURIComponent(back)}` : ""}`;

export default function PhoneAppInviteBar({ code, token }: { code: string; token: string }) {
  const [name, setName] = useState<string | null>(null);
  const lastLoad = useRef(0);
  const loadRef = useRef<() => void>(() => {});

  useEffect(() => {
    let alive = true;
    const load = () => {
      lastLoad.current = Date.now();
      fetch(`/api/public/me/app-invite?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => {
          if (alive && j?.ok) setName(j.invite ? String(j.name ?? "") : null);
        })
        .catch(() => {});
    };
    loadRef.current = load;
    load();
    return () => {
      alive = false;
    };
  }, [code, token]);

  // ⏳ Registrierung läuft meist in einem 2. Tab → beim Zurückkommen (Tab sichtbar / Speicher geändert) neu prüfen;
  //    beim Server höchstens 1×/Min. nachfragen (verschwindet nach dem Verknüpfen im 👥 Admin)
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => {
      setTick((n) => n + 1);
      if (Date.now() - lastLoad.current > 60_000) loadRef.current();
    };
    const onVis = () => {
      if (document.visibilityState === "visible") bump();
    };
    window.addEventListener("storage", bump);
    window.addEventListener("focus", bump);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("storage", bump);
      window.removeEventListener("focus", bump);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  if (name == null) return null;
  const back = `/s/${code}/spieler/${token}`;
  // ⏳ auf diesem Gerät schon registriert (app/register) → nur noch auf die Freischaltung warten
  if (isRegisteredHere(back, name)) {
    return (
      <div className="mt-4 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
        <div className="text-sm font-bold">⏳ App-Konto wartet auf Freischaltung</div>
        <div className="mt-0.5 text-xs text-neutral-600">
          Du hast dich schon registriert. Sobald der Admin dein Konto freischaltet und mit deinem Spielerprofil verknüpft,
          verschwindet dieser Hinweis – dann kannst du dich in der App anmelden und alles ansehen.
        </div>
      </div>
    );
  }
  return (
    <div className="mt-4 rounded-2xl bg-violet-50 p-3 ring-1 ring-violet-200">
      <div className="text-sm font-bold">📲 Noch kein App-Konto?</div>
      <div className="mt-0.5 text-xs text-neutral-600">
        Registriere dich – dann wird dein Spielerprofil mit deinem Konto verknüpft. Du kannst dein Profil bearbeiten, alle
        Statistiken einsehen und vergangene Turniere jederzeit anschauen.
      </div>
      <a
        href={registerHref(name, back)}
        target="_blank"
        rel="noopener"
        className="mt-2 inline-block rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white"
      >
        Jetzt registrieren
      </a>
    </div>
  );
}
