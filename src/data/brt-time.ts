const BRT_TIME_ZONE = 'America/Sao_Paulo'
const BRT_OFFSET_MS = -3 * 60 * 60 * 1000

let cachedFormatter: Intl.DateTimeFormat | null = null

function brtFormatter(): Intl.DateTimeFormat | null {
  if (cachedFormatter) return cachedFormatter
  try {
    cachedFormatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: BRT_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    })
    return cachedFormatter
  } catch {
    return null
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function fixedBrtParts(ms: number): { timeBrt: string; dateBrt: string } {
  const date = new Date(ms + BRT_OFFSET_MS)
  return {
    timeBrt: `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`,
    dateBrt: `${pad2(date.getUTCDate())}/${pad2(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`
  }
}

/** `HH:MM:SS` e `DD/MM/YYYY` em America/Sao_Paulo (BRT, GMT-3), sem UTC cru. */
export function formatBrtClockParts(ms: number): { timeBrt: string; dateBrt: string } {
  if (!Number.isFinite(ms)) return { timeBrt: '', dateBrt: '' }
  const formatter = brtFormatter()
  if (!formatter) return fixedBrtParts(ms)
  try {
    const parts = formatter.formatToParts(new Date(ms))
    const pick = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((part) => part.type === type)?.value ?? ''
    const day = pick('day')
    const month = pick('month')
    const year = pick('year')
    const hour = pick('hour')
    const minute = pick('minute')
    const second = pick('second')
    if (day && month && year && hour && minute && second) {
      return {
        timeBrt: `${hour}:${minute}:${second}`,
        dateBrt: `${day}/${month}/${year}`
      }
    }
  } catch {
    // fallback fixo GMT-3 abaixo
  }
  return fixedBrtParts(ms)
}
