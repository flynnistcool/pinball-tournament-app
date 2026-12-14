// 🧩 Daten aus Stern-Webseiten lesen (Next.js liefert sie als "__next_f.push"-Blöcke im HTML).
// Reine Funktionen ohne Stern-Zugriff. Übernommen aus der Stern-Statistik-App (trophy.js).

const PUSH_RE = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;

/** Setzt die Seitendaten aus allen push-Blöcken zu einem Text zusammen. */
export function flightText(body: string): string {
  if (!body.includes("__next_f.push")) return body;
  let out = "";
  for (const m of body.matchAll(PUSH_RE)) out += JSON.parse(m[1]) as string;
  return out;
}

/** Liest ab "start" (eine öffnende Klammer) ein vollständiges JSON-Objekt. */
export function readObject(text: string, start: number): Record<string, unknown> | null {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Sucht das Objekt, das den Schlüssel an Position "keyIndex" enthält. */
export function enclosingObject(text: string, keyIndex: number): Record<string, unknown> | null {
  let depth = 0;
  let start = keyIndex;
  for (; start > 0; start--) {
    if (text[start] === "}") depth += 1;
    else if (text[start] === "{") {
      if (depth === 0) break;
      depth -= 1;
    }
  }
  return readObject(text, start);
}
