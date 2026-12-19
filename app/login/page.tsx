"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabaseBrowser";
import { Card, CardBody, CardHeader, Input, Button, Pill } from "@/components/ui";

export default function LoginPage() {
  const sb = supabaseBrowser();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await sb.auth.getSession();
      if (data.session) location.href = "/";
    })();
  }, []);

  async function onLogin() {
    setBusy(true); setMsg(null);
    const { error } = await sb.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      const status = Number((error as { status?: number }).status ?? 0);
      const code = String((error as { code?: string }).code ?? "");
      if (status === 429 || code.includes("rate_limit") || /rate limit/i.test(error.message)) {
        return setMsg("⏳ Zu viele Anmeldeversuche – bitte ca. 5 Minuten warten und dann nochmal probieren.");
      }
      return setMsg(error.message);
    }
    location.href = "/";
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm text-neutral-500"></div>
              <div className="text-lg font-semibold">Anmelden</div>
            </div>
          </div>
        </CardHeader>
        <CardBody>
          <div className="space-y-3">
            <div>
              <div className="mb-1 text-sm text-neutral-600">E-Mail</div>
              <Input value={email} onChange={(e)=>setEmail(e.target.value)} inputMode="email" placeholder="admin@example.com" />
            </div>
            <div>
              <div className="mb-1 text-sm text-neutral-600">Passwort</div>
              <Input value={password} onChange={(e)=>setPassword(e.target.value)} type="password" placeholder="••••••••" />
            </div>
            <Button disabled={busy} onClick={onLogin} className="w-full">Anmelden</Button>
            {msg && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{msg}</div>}
            <div className="text-center text-xs text-neutral-500">
              Noch kein Konto?{" "}
              <a href="/register" className="font-semibold text-blue-700 hover:underline">Registrieren</a>
              {" "}– der Admin schaltet dich danach frei.
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
