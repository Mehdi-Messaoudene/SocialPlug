/** Les dates du calendrier sont des jours civils UTC, indépendants du fuseau du PC. */
export function calendarAnchor(now: Date, timeZone: string): Date {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(day + "T12:00:00Z");
}
export function shiftCalendarMonth(anchor: Date, delta: number): Date {
  return new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + delta, 1, 12),
  );
}
/** Préremplit datetime-local dans le fuseau du brouillon. */
export function utcToZonedDateTimeInput(
  value: string,
  timeZone: string,
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}
/** Convertit une saisie datetime-local dans le fuseau choisi, pas celui du navigateur. */
export function zonedDateTimeToUtc(value: string, timeZone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))
    throw new Error("Date et heure requises.");
  const [year, month, day, hour, minute] = value.split(/[-T:]/).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  const civil = new Date(wanted);
  if (
    civil.getUTCFullYear() !== year ||
    civil.getUTCMonth() !== month - 1 ||
    civil.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  )
    throw new Error("Date ou heure invalide.");
  let candidate = wanted;
  const formatted = (timestamp: number) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(timestamp);
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)!.value);
    return Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
    );
  };
  for (let i = 0; i < 3; i++) candidate += wanted - formatted(candidate);
  if (formatted(candidate) !== wanted)
    throw new Error(
      "Cette heure n’existe pas dans le fuseau choisi (changement d’heure).",
    );
  return new Date(candidate).toISOString();
}
