"use client";

// 🚪 Hängt den Inhalt direkt an <body> – für Vollbild-Overlays/Dialoge (position: fixed), die sonst in einem
// schwebenden Fenster (FloatingWindow: overflow + backdrop-blur) eingesperrt wären.

import { useEffect, useState, type ReactNode } from "react";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert (createPortal funktioniert trotzdem)
import { createPortal } from "react-dom";

export default function BodyPortal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}
