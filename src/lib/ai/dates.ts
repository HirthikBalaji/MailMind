export interface ResolvedDeadline {
  date: Date | null;
  isInferred: boolean;
  label: string | null;
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

function getLocalParts(
  referenceDate: Date,
  timezone: string
): { year: number; month: number; day: number; weekday: number } {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "long",
    });
    const parts = formatter.formatToParts(referenceDate);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const year = Number(get("year"));
    const month = Number(get("month"));
    const day = Number(get("day"));
    const weekdayName = get("weekday").toLowerCase();
    const weekday = WEEKDAYS[weekdayName] ?? referenceDate.getUTCDay();
    return { year, month, day, weekday };
  } catch {
    return {
      year: referenceDate.getUTCFullYear(),
      month: referenceDate.getUTCMonth() + 1,
      day: referenceDate.getUTCDate(),
      weekday: referenceDate.getUTCDay(),
    };
  }
}

function buildEndOfDayUtc(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 17, 0, 0, 0));
}

function addDays(base: { year: number; month: number; day: number }, days: number): Date {
  const d = buildEndOfDayUtc(base.year, base.month, base.day);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/**
 * Resolves explicit ISO deadlines or relative natural-language dates
 * ("today", "tomorrow", "next Friday", "in 3 days") against the message timestamp
 * and user's configured timezone. Never invents a deadline without supporting text.
 */
export function resolveDeadlineDate(params: {
  explicitIso: string | null | undefined;
  relativeText?: string | null;
  isModelInferred?: boolean;
  referenceTimestamp: Date;
  timezone: string;
}): ResolvedDeadline {
  const { explicitIso, relativeText, isModelInferred, referenceTimestamp, timezone } = params;

  if (explicitIso && explicitIso.trim()) {
    const trimmed = explicitIso.trim();
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return {
        date: parsed,
        isInferred: Boolean(isModelInferred),
        label: relativeText?.trim() || trimmed,
      };
    }
  }

  const phrase = (relativeText ?? "").toLowerCase().trim();
  if (!phrase) {
    return { date: null, isInferred: false, label: null };
  }

  const local = getLocalParts(referenceTimestamp, timezone);

  if (/\b(today|tonight|eod|end of day)\b/.test(phrase)) {
    return {
      date: addDays(local, 0),
      isInferred: true,
      label: relativeText ?? "Today",
    };
  }

  if (/\btomorrow\b/.test(phrase)) {
    return {
      date: addDays(local, 1),
      isInferred: true,
      label: relativeText ?? "Tomorrow",
    };
  }

  const inDaysMatch = phrase.match(/\bin\s+(\d{1,2})\s+days?\b/);
  if (inDaysMatch?.[1]) {
    const offset = Number(inDaysMatch[1]);
    return {
      date: addDays(local, offset),
      isInferred: true,
      label: relativeText ?? `In ${offset} days`,
    };
  }

  if (/\b(end of week|eow|this week)\b/.test(phrase)) {
    const daysToFriday = (5 - local.weekday + 7) % 7;
    return {
      date: addDays(local, daysToFriday === 0 ? 0 : daysToFriday),
      isInferred: true,
      label: relativeText ?? "End of week",
    };
  }

  const weekdayMatch = phrase.match(
    /\b(next|this)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/
  );
  if (weekdayMatch?.[2]) {
    const targetDay = WEEKDAYS[weekdayMatch[2]] ?? 5;
    let delta = (targetDay - local.weekday + 7) % 7;
    if (weekdayMatch[1] === "next") {
      delta = delta === 0 ? 7 : delta + (delta <= 2 ? 7 : 0);
    } else if (delta === 0) {
      delta = 7;
    }
    return {
      date: addDays(local, delta),
      isInferred: true,
      label: relativeText ?? weekdayMatch[0],
    };
  }

  return { date: null, isInferred: false, label: null };
}

export function formatLocalDateKey(date: Date, timezone: string): string {
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return fmt.format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
