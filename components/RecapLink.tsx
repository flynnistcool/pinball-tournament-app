// 🎬 Link zum Turnier-Rückblick (/s/<CODE>/rueckblick) – öffnet in neuem Tab
export default function RecapLink({ code, className = "" }: { code: string; className?: string }) {
  if (!code) return null;
  return (
    <a
      href={`/s/${encodeURIComponent(String(code).toUpperCase())}/rueckblick`}
      target="_blank"
      rel="noopener noreferrer"
      className={
        "inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-indigo-700" +
        (className ? " " + className : "")
      }
    >
      🎬 Turnier-Rückblick
    </a>
  );
}
