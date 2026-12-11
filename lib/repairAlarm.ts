// 🔔 Alarm-Ton für eine Reparatur-Meldung (2 × 3 steigende Töne, ohne Datei) – nur im Browser aufrufen.

export function playRepairAlarm(vol = 0.8): void {
  const v = Math.max(0, Math.min(1, vol));
  if (v <= 0.001) return;
  try {
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as
      | typeof AudioContext
      | undefined;
    if (!AC) return;
    const ctx = new AC();
    const t0 = ctx.currentTime + 0.02;
    const peak = 0.32 * v; // 0.8 ≈ bisherige Lautstärke (0.25)
    [660, 880, 1100, 660, 880, 1100].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "square";
      o.frequency.value = f;
      const at = t0 + i * 0.18 + (i >= 3 ? 0.25 : 0);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.17);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 2000);
  } catch {
    /* Ton ist nur Zusatz */
  }
}
