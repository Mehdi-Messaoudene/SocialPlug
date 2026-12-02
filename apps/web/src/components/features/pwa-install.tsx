"use client";
import Image from "next/image";
import { Download, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePwa } from "@/components/pwa-provider";

export function PwaInstall() {
  const { installed, canInstall, installing, install } = usePwa();
  return (
    <section
      className="panel section-spaced"
      id="install-app"
      aria-labelledby="install-app-title"
    >
      <div className="flex items-center gap-3">
        <Image
          src="/icons/icon-192.png"
          width={48}
          height={48}
          alt=""
          unoptimized
        />
        <div>
          <h2 id="install-app-title">Installer SocialPlug</h2>
          <p className="section-description">
            Un accès direct depuis ton bureau, dans une fenêtre dédiée.
          </p>
        </div>
      </div>
      <p className="section-description section-spaced">
        SocialPlug reste sur ce PC. Le serveur local doit fonctionner pour
        accéder aux comptes et aux publications.
      </p>
      {installed ? (
        <p role="status" className="flex items-center gap-2">
          <Check size={18} /> SocialPlug est disponible en application.
        </p>
      ) : canInstall ? (
        <Button
          type="button"
          disabled={installing}
          onClick={() => {
            void install();
          }}
        >
          <Download size={18} />
          {installing ? "Installation…" : "Installer l’application"}
        </Button>
      ) : (
        <p>
          Utilise le bouton d’installation dans la barre d’adresse ou le menu de
          Chrome ou Edge, si ton navigateur le propose.
        </p>
      )}
    </section>
  );
}
