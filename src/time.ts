const pad = (n: number, width = 2) => String(n).padStart(width, "0")

/** The calendar date in the local time zone, as `2026-12-20` (decision D33). The local date is the one a person sees on their own calendar. */
export function localDate(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** An RFC 3339 timestamp in the local time zone with its UTC offset, to the second, such as `2026-12-20T09:03:22-05:00`. Its first ten characters are `localDate`. */
export function localTimestamp(now: Date = new Date()): string {
  const offset = -now.getTimezoneOffset()
  const sign = offset < 0 ? "-" : "+"
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  return `${localDate(now)}T${time}${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
}
