// 🏷️ Feste Tag-Liste für Flipper (location_machines.tags) – feste IDs, damit es keine Tippfehler gibt.
// Zuerst für den Abenteuer-Modus: Orte wünschen sich Tags, die App sucht einen passenden Flipper.
// Nur Stimmung – Tags haben KEINE Auswirkung aufs Ergebnis.
// Neue Tags einfach hinten anhängen; IDs nie umbenennen (stehen so in der DB).

export type MachineTag = { id: string; icon: string; label: string };

export const MACHINE_TAGS: MachineTag[] = [
  { id: "ritter", icon: "🏰", label: "Ritter/Burg" },
  { id: "magie", icon: "✨", label: "Magie/Fantasy" },
  { id: "horror", icon: "🦇", label: "Horror/Dunkel" },
  { id: "monster", icon: "👹", label: "Monster" },
  { id: "musik", icon: "🎸", label: "Musik" },
  { id: "wasser", icon: "🌊", label: "Wasser" },
  { id: "natur", icon: "🌿", label: "Wald/Dschungel/Natur" },
  { id: "weltraum", icon: "🚀", label: "Weltraum" },
  { id: "feuer", icon: "🔥", label: "Feuer" },
  { id: "eis", icon: "🧊", label: "Eis" },
  { id: "western", icon: "🤠", label: "Western" },
  { id: "sport", icon: "🏁", label: "Rennen/Sport" },
  { id: "film", icon: "🦸", label: "Comic/Film" },
  { id: "gluecksspiel", icon: "🎰", label: "Glücksspiel" },
  { id: "klassiker", icon: "🕰️", label: "Klassiker" },
];

const BY_ID = new Map(MACHINE_TAGS.map((t) => [t.id, t]));

export function machineTagById(id: string): MachineTag | null {
  return BY_ID.get(id) ?? null;
}

/** Nur bekannte Tag-IDs, ohne Doppelte, in Listen-Reihenfolge. */
export function normalizeMachineTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const wanted = new Set(raw.map((x) => String(x ?? "").trim().toLowerCase()));
  return MACHINE_TAGS.filter((t) => wanted.has(t.id)).map((t) => t.id);
}
