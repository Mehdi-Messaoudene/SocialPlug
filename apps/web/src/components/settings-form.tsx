"use client";
import { useActionState, useState } from "react";
import { settingsAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldGroup, Field, FieldLabel, FieldDescription } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
export function SettingsForm({ name, timezone }: { name: string; timezone: string }) {
  const [state, action, pending] = useActionState(settingsAction, {});
  const [profileName, setProfileName] = useState(name);
  const [zone, setZone] = useState(timezone);
  return <form action={action} className="form-stack"><FieldGroup>
    <Field><FieldLabel htmlFor="name">Nom de votre espace</FieldLabel><Input name="name" id="name" required maxLength={80} value={profileName} onChange={event => setProfileName(event.target.value)} /></Field>
    <Field><FieldLabel htmlFor="timezone">Fuseau horaire</FieldLabel><Input name="timezone" id="timezone" required value={zone} onChange={event => setZone(event.target.value)} list="timezones" /><datalist id="timezones"><option value="Africa/Algiers" /><option value="Europe/Paris" /><option value="UTC" /></datalist><FieldDescription>Identifiant IANA, par exemple Africa/Algiers.</FieldDescription></Field>
    </FieldGroup>{state.error && <Alert variant="destructive" role="alert"><AlertDescription>{state.error}</AlertDescription></Alert>}
    {state.success && <p role="status" className="form-success">{state.success}</p>}
    <Button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer les réglages"}</Button>
  </form>;
}
