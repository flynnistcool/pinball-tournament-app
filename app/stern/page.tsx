"use client";

// 🎯 Stern-Seite zum direkten Aufrufen (/stern) – derselbe Inhalt wie der Reiter „Stern“ auf der Übersichtsseite.

import SternTab from "@/app/t/SternTab";

export default function SternPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <a href="/t" className="text-sm text-neutral-500 hover:underline">
        ← Zur App
      </a>
      <h1 className="text-2xl font-bold">⭐ Stern</h1>
      <SternTab />
    </div>
  );
}
