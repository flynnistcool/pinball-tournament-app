"use client";

// ⭐ „ℹ️ Wie bekomme ich XP?“ – aufklappbare Liste am Handy (Reiter Turnier, unter 🎖️ Ränge). Inhalt: lib/xpRulesInfo.

import { useState } from "react";
import { xpRuleLines } from "@/lib/xpRulesInfo";

export default function XpRulesInfo() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen((v) => !v)} className="px-1 text-xs font-semibold text-amber-700 underline-offset-2 hover:underline">
        ℹ️ Wie bekomme ich XP? {open ? "▲" : "▼"}
      </button>
      {open ? (
        <div className="mt-1 rounded-2xl bg-white p-3 shadow-sm">
          <div className="space-y-1">
            {xpRuleLines().map((l, i) => (
              <div key={i} className="flex items-baseline gap-2 text-xs">
                <span className="w-5 shrink-0 text-center">{l.icon}</span>
                <span className="min-w-0 flex-1 text-neutral-700">{l.text}</span>
                <span className="shrink-0 font-bold tabular-nums text-amber-700">{l.xp}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 text-[11px] text-neutral-400">
            Gutgeschrieben wird am Turnierende. XP gehen nie verloren – mit jedem Abend kommst du dem nächsten Rang näher.
          </div>
        </div>
      ) : null}
    </div>
  );
}
