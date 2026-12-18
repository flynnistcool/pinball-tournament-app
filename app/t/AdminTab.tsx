"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import BotLab from "@/components/BotLab";
import UsersAdmin from "@/components/UsersAdmin";
import NotificationsOverview from "@/components/NotificationsOverview";
import AdminSection, { useAccordion } from "@/components/AdminSection";
import AdventureMapsAdmin from "@/components/AdventureMapsAdmin";
import XpAdminPanel from "@/components/XpAdminPanel";

/**
 * Admin-only tab content – als Ziehharmonika (immer nur ein Oberpunkt offen, das Gerät merkt sich welcher).
 *
 * IMPORTANT: The visibility of this tab is controlled in app/t/page.tsx via `isAdmin`.
 * When you add real actions (migrations, point-system changes, rebuilds, etc.),
 * make sure the corresponding API routes also enforce admin permissions server-side.
 */
export default function AdminTab() {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [openId, toggle] = useAccordion("pb:admin:openSection");

  async function runPlaceholder(key: string, label: string) {
    try {
      setBusyKey(key);
      // Placeholder: wire this to a real API route later.
      alert(label);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="text-lg font-semibold">Admin</div>
        <div className="text-sm text-neutral-600">Einen Punkt antippen zum Aufklappen.</div>
      </div>

      <div className="space-y-2">
        <AdminSection
          id="users"
          icon="👥"
          title="Benutzer & Rechte"
          hint="Logins anlegen, Rollen verteilen (Admin / Zuschauer) und mit einem Spielerprofil verknüpfen"
          open={openId === "users"}
          onToggle={toggle}
        >
          <UsersAdmin />
        </AdminSection>

        <AdminSection
          id="bots"
          icon="🤖"
          title="Bots"
          hint="🔬 Bot-Labor: Was würde welcher KI-Bot an einem Flipper würfeln – und warum? (speichert nichts)"
          open={openId === "bots"}
          onToggle={toggle}
        >
          <BotLab />
        </AdminSection>

        <AdminSection
          id="adventure"
          icon="🗺️"
          title="Abenteuer"
          hint="Karten bearbeiten: Orte, Gegner, Belohnungen, Voraussetzungen, Wege, Wunsch-Flipper"
          open={openId === "adventure"}
          onToggle={toggle}
        >
          <AdventureMapsAdmin />
        </AdminSection>

        <AdminSection
          id="notifications"
          icon="🔔"
          title="Meldungen & Sounds"
          hint="Welche Mitteilung erscheint wo (TV / Admin / Handy), wie lange und mit welchem Ton"
          open={openId === "notifications"}
          onToggle={toggle}
        >
          <NotificationsOverview />
        </AdminSection>

        <AdminSection
          id="xp"
          icon="⭐"
          title="XP & Ränge"
          hint="🎭 Rang-Namen (Star Wars, Star Trek, X-Men, …) für alle umstellen · XP-Übersicht und neu rechnen"
          open={openId === "xp"}
          onToggle={toggle}
        >
          <XpAdminPanel />
        </AdminSection>

        <AdminSection
          id="maintenance"
          icon="🛠️"
          title="Wartung"
          hint="Punktesystem, Rebuild, Daten-Checks (noch Platzhalter)"
          open={openId === "maintenance"}
          onToggle={toggle}
        >
          <div className="space-y-4">
            <div>
              <div className="mb-2 text-sm font-semibold">Punktesystem</div>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button
                  onClick={() => runPlaceholder("apply_points", "Neues Punktesystem übernommen (Platzhalter)")}
                  disabled={busyKey !== null}
                >
                  {busyKey === "apply_points" ? "…" : "Neues Punktesystem übernehmen"}
                </Button>
                <Button
                  onClick={() => runPlaceholder("preview_points", "Vorschau/Simulation gestartet (Platzhalter)")}
                  disabled={busyKey !== null}
                >
                  {busyKey === "preview_points" ? "…" : "Vorschau / Simulation"}
                </Button>
              </div>
            </div>
            <div>
              <div className="mb-2 text-sm font-semibold">Wartung</div>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button onClick={() => runPlaceholder("rebuild", "Rebuild angestoßen (Platzhalter)")} disabled={busyKey !== null}>
                  {busyKey === "rebuild" ? "…" : "Stats/Leaderboards rebuild"}
                </Button>
                <Button onClick={() => runPlaceholder("checks", "Daten-Checks gestartet (Platzhalter)")} disabled={busyKey !== null}>
                  {busyKey === "checks" ? "…" : "Daten-Checks"}
                </Button>
              </div>
            </div>
          </div>
        </AdminSection>
      </div>
    </div>
  );
}
