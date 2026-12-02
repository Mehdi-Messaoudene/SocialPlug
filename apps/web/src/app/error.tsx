"use client";
import { Button } from "@/components/ui/button";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="login-page">
      <div className="login-card">
        <h1>Votre espace est indisponible</h1>
        <p>
          Une erreur empêche l’affichage de cette page. Réessayez dans un instant.
        </p>
        <Button onClick={reset}>Réessayer</Button>
      </div>
    </main>
  );
}
