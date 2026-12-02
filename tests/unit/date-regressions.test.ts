import { it, expect } from "vitest";
import {
  zonedDateTimeToUtc,
  calendarAnchor,
  shiftCalendarMonth,
  utcToZonedDateTimeInput,
} from "../../packages/shared/src/dates";
it("préremplit la date d'un brouillon en heure d'Alger, y compris à minuit", () => {
  expect(
    utcToZonedDateTimeInput("2026-10-26T19:30:00.000Z", "Africa/Algiers"),
  ).toBe("2026-10-26T20:30");
  expect(
    utcToZonedDateTimeInput("2026-10-26T23:00:00.000Z", "Africa/Algiers"),
  ).toBe("2026-10-27T00:00");
});
it.each([
  "2026-02-31T09:00",
  "2026-13-01T09:00",
  "2026-10-18T24:00",
  "2026-10-18T09:60",
])("refuse la date civile invalide %s", (date) => {
  expect(() => zonedDateTimeToUtc(date, "Africa/Algiers")).toThrow();
});
it("n’ignore pas février en avançant depuis le 31 janvier", () => {
  expect(
    shiftCalendarMonth(new Date("2026-01-31T12:00:00Z"), 1).toISOString(),
  ).toBe("2026-02-01T12:00:00.000Z");
  expect(
    shiftCalendarMonth(new Date("2026-03-31T12:00:00Z"), -1).toISOString(),
  ).toBe("2026-02-01T12:00:00.000Z");
});
it("ancre le calendrier sur le jour du profil, aux deux extrêmes UTC", () => {
  expect(
    calendarAnchor(
      new Date("2026-10-18T11:00:00Z"),
      "Pacific/Kiritimati",
    ).toISOString(),
  ).toBe("2026-10-19T12:00:00.000Z");
  expect(
    calendarAnchor(
      new Date("2026-10-18T05:00:00Z"),
      "Pacific/Pago_Pago",
    ).toISOString(),
  ).toBe("2026-10-17T12:00:00.000Z");
});
