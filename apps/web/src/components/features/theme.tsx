"use client";
import { useTransition, useState } from "react";
import { themeChangeAction } from "@/app/actions";
export function ThemeControl({
  initialTheme = "light",
}: {
  initialTheme?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <section className="panel section-spaced">
      <h2>Apparence</h2>
      <label className="section-spaced" htmlFor="theme">
        Thème du dashboard
      </label>
      <select
        id="theme"
        className="native-select section-spaced"
        disabled={pending}
        defaultValue={initialTheme}
        onChange={(e) => {
          const theme = e.target.value as "light" | "dark";
          startTransition(async () => {
            try {
              await themeChangeAction(theme);
              document.documentElement.classList.toggle(
                "dark",
                theme === "dark",
              );
            } catch {
              setError("Impossible de changer le thème.");
            }
          });
        }}
      >
        <option value="light">Clair</option>
        <option value="dark">Sombre</option>
      </select>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
