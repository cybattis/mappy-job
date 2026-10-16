const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
});
const offset = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris", timeZoneName: "longOffset",
});

// Paris changes clocks after midnight. Resolve each calendar boundary separately
// so yesterday can contain 23, 24 or 25 hours.
const midnight = (anchor: number): string => {
  const zone = offset.formatToParts(new Date(anchor)).find(part => part.type === "timeZoneName")?.value;
  const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(zone ?? "");
  if (!match) throw new Error("FRANCE_TRAVAIL_DAY_INVALID");
  const minutes = (Number(match[2]) * 60 + Number(match[3])) * (match[1] === "+" ? 1 : -1);
  return new Date(anchor - minutes * 60_000).toISOString().replace(".000Z", "Z");
};

const calendarAnchor = (now: Date): number => {
  const parts = calendar.formatToParts(now);
  const part = (type: "year" | "month" | "day") => Number(parts.find(value => value.type === type)!.value);
  return Date.UTC(part("year"), part("month") - 1, part("day"));
};

export function yesterdayFranceTravailWindow(now: Date): { from: string; to: string; endExclusive: true } {
  const today = calendarAnchor(now);
  return { from: midnight(today - 86_400_000), to: midnight(today), endExclusive: true };
}

export const nextFranceTravailDay = (now: Date): Date => new Date(midnight(calendarAnchor(now) + 86_400_000));
