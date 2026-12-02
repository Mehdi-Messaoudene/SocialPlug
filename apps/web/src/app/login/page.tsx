import { Globe2, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { currentSession } from "@/lib/session";
import { Brand } from "@/components/brand";
import { LoginForm } from "@/components/login-form";
import { Separator } from "@/components/ui/separator";
export const dynamic = "force-dynamic";
export default async function LoginPage() {
  // Une panne de DB doit permettre d’afficher le formulaire et son erreur de connexion.
  const session = await currentSession().catch(() => null);
  if (session) redirect("/");
  return (
    <main className="login-page">
      <div className="login-card">
        <Brand />
        <div className="login-heading">
          <h1>Bienvenue dans SocialPlug</h1>
          <p>Connectez-vous pour accéder à votre espace.</p>
        </div>
        <LoginForm />
        <Separator />
        <p className="login-footer">
          <Globe2 aria-hidden="true" /> Local · Votre espace personnel
        </p>
      </div>
      <p className="login-note">
        <ShieldCheck aria-hidden="true" /> Un seul espace. Vos comptes, sous
        votre contrôle.
      </p>
    </main>
  );
}
