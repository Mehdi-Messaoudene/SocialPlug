"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type PwaState = {
  installed: boolean;
  canInstall: boolean;
  installing: boolean;
  install: () => Promise<void>;
};
const PwaContext = createContext<PwaState | null>(null);

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const syncDisplayMode = () => setInstalled(media.matches);
    syncDisplayMode();
    const available = (event: Event) => {
      event.preventDefault();
      setEvent(event as InstallEvent);
    };
    const completed = () => {
      setInstalled(true);
      setEvent(null);
    };
    window.addEventListener("beforeinstallprompt", available);
    window.addEventListener("appinstalled", completed);
    media.addEventListener("change", syncDisplayMode);
    if (
      process.env.NODE_ENV === "production" &&
      "serviceWorker" in navigator &&
      window.isSecureContext
    ) {
      void navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {
          console.warn(
            "SocialPlug : le mode hors connexion n’a pas pu être préparé.",
          );
        });
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", available);
      window.removeEventListener("appinstalled", completed);
      media.removeEventListener("change", syncDisplayMode);
    };
  }, []);
  const install = useCallback(async () => {
    if (!event) return;
    setInstalling(true);
    try {
      await event.prompt();
      await event.userChoice;
    } catch {
      console.warn(
        "SocialPlug : utilise le menu du navigateur pour réessayer l’installation.",
      );
    } finally {
      setEvent(null);
      setInstalling(false);
    }
  }, [event]);
  return (
    <PwaContext.Provider
      value={{ installed, canInstall: Boolean(event), installing, install }}
    >
      {children}
    </PwaContext.Provider>
  );
}

export function usePwa() {
  const value = useContext(PwaContext);
  if (!value) throw new Error("PwaProvider requis.");
  return value;
}
