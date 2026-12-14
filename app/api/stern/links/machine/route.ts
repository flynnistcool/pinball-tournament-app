import { NextResponse } from "next/server";
import { setMachineSternId } from "@/lib/stern/links";
import { SternTablesMissing } from "@/lib/stern/store";

// 🔗 POST /api/stern/links/machine { locationMachineId, sternMachineId } – Stern-Gerät eines Flippers setzen (null = lösen). Nur Admins (POST).

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { locationMachineId?: string; sternMachineId?: number | string | null };
  const id = String(body.locationMachineId || "");
  if (!id) return NextResponse.json({ ok: false, error: "locationMachineId fehlt" }, { status: 400 });
  const raw = body.sternMachineId;
  const sternId = raw === null || raw === undefined || raw === "" ? null : Number(raw);
  if (sternId !== null && !Number.isInteger(sternId)) return NextResponse.json({ ok: false, error: "Ungültiges Stern-Gerät" }, { status: 400 });
  try {
    await setMachineSternId(id, sternId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const status = err instanceof SternTablesMissing ? 409 : 500;
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status });
  }
}
