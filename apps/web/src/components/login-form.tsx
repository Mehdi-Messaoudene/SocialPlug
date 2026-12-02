"use client";
import { useActionState, useState } from "react";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { loginAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, {});
  const [visible, setVisible] = useState(false);
  return <form action={action} className="form-stack">
    <FieldGroup><Field data-invalid={Boolean(state.error)}>
      <FieldLabel htmlFor="password">Mot de passe</FieldLabel>
      <div className="password-wrap"><LockKeyhole aria-hidden="true" className="password-lock" />
        <Input id="password" name="password" type={visible ? "text" : "password"} autoComplete="current-password" required maxLength={72} placeholder="Votre mot de passe" aria-invalid={Boolean(state.error)} aria-describedby={state.error ? "login-error" : undefined} />
        <button className="password-toggle" type="button" onClick={() => setVisible(v => !v)} aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}>{visible ? <EyeOff /> : <Eye />}</button>
      </div>
    </Field></FieldGroup>
    {state.error && <Alert variant="destructive" id="login-error" role="alert"><AlertDescription>{state.error}</AlertDescription></Alert>}
    <Button type="submit" disabled={pending}>{pending ? "Connexion…" : "Se connecter"}</Button>
  </form>;
}
