// 🖼️ Bild im Browser verkleinern (kleinere Übertragung, schnellere Erkennung, wenig Speicher).
// Genutzt von 📷 PhoneOcrButton und ➕ "Foto aus Mediathek" in der Score-Foto-Galerie. Nur im Browser aufrufen.

/** Datei → JPEG (max. maxW px lange Seite) als reines base64 (ohne "data:…;base64,") */
export async function fileToDownscaledBase64(file: File, maxW = 1400, quality = 0.8): Promise<string> {
  const dataUrl: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(new Error("Foto konnte nicht gelesen werden"));
    r.readAsDataURL(file);
  });
  const img = document.createElement("img");
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Foto konnte nicht geladen werden"));
    img.src = dataUrl;
  });
  let out = dataUrl;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w && h) {
    const scale = Math.min(1, maxW / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      out = canvas.toDataURL("image/jpeg", quality);
    }
  }
  const idx = out.indexOf("base64,");
  return idx >= 0 ? out.slice(idx + "base64,".length) : out;
}
