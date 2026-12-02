"use client";
import { useActionState } from "react";
import { passwordChangeAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field";
export function PasswordForm() {
  const [state, action, pending] = useActionState(passwordChangeAction, {});
  return (
    <section className="panel section-spaced">
      <h2>Mot de passe du dashboard</h2>
      <form action={action} className="form-stack feature-form">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="current-password">
              Mot de passe actuel
            </FieldLabel>
            <Input
              id="current-password"
              type="password"
              name="current"
              autoComplete="current-password"
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="new-password">Nouveau mot de passe</FieldLabel>
            <Input
              id="new-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
            />
          </Field>
        </FieldGroup>
        {state.error && (
          <p className="form-error" role="alert">
            {state.error}
          </p>
        )}
        <Button disabled={pending}>
          Changer le mot de passe et fermer les sessions
        </Button>
      </form>
    </section>
  );
}
