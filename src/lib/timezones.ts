/** Time zones to pick from. The short name is fixed where browsers would only say "GMT+8". */
export const TIMEZONES: { zone: string; label: string; short?: string; countries: string[] }[] = [
  { zone: 'Asia/Manila', label: 'Philippines', short: 'PHT', countries: ['Philippines'] },
  { zone: 'Asia/Bangkok', label: 'Thailand', short: 'ICT', countries: ['Thailand'] },
  { zone: 'Asia/Ho_Chi_Minh', label: 'Vietnam, Cambodia, Laos', short: 'ICT', countries: ['Vietnam', 'Cambodia', 'Laos'] },
  { zone: 'Asia/Singapore', label: 'Singapore', short: 'SGT', countries: ['Singapore'] },
  { zone: 'Asia/Kuala_Lumpur', label: 'Malaysia', short: 'MYT', countries: ['Malaysia'] },
  { zone: 'Asia/Jakarta', label: 'Indonesia (Jakarta)', short: 'WIB', countries: ['Indonesia'] },
  { zone: 'Asia/Makassar', label: 'Indonesia (Bali)', short: 'WITA', countries: [] },
  { zone: 'Asia/Taipei', label: 'Taiwan', short: 'TST', countries: ['Taiwan'] },
  { zone: 'Asia/Hong_Kong', label: 'Hong Kong', short: 'HKT', countries: ['Hong Kong'] },
  { zone: 'Asia/Macau', label: 'Macau', short: 'MOT', countries: ['Macau'] },
  { zone: 'Asia/Shanghai', label: 'China', short: 'CST', countries: ['China'] },
  { zone: 'Asia/Tokyo', label: 'Japan', short: 'JST', countries: ['Japan'] },
  { zone: 'Asia/Seoul', label: 'South Korea', short: 'KST', countries: ['South Korea'] },
  { zone: 'Asia/Yangon', label: 'Myanmar', short: 'MMT', countries: ['Myanmar'] },
  { zone: 'Asia/Kolkata', label: 'India, Sri Lanka', short: 'IST', countries: ['India', 'Sri Lanka'] },
  { zone: 'Asia/Dubai', label: 'United Arab Emirates', short: 'GST', countries: ['United Arab Emirates'] },
  { zone: 'Australia/Sydney', label: 'Australia (Sydney, Melbourne)', countries: [] },
  { zone: 'Australia/Brisbane', label: 'Australia (Brisbane)', countries: [] },
  { zone: 'Australia/Perth', label: 'Australia (Perth)', countries: [] },
  { zone: 'Pacific/Auckland', label: 'New Zealand', countries: ['New Zealand'] },
  { zone: 'Europe/London', label: 'United Kingdom', countries: ['United Kingdom'] },
  {
    zone: 'Europe/Paris',
    label: 'Central Europe (Paris, Berlin, Madrid, Rome)',
    countries: ['France', 'Germany', 'Italy', 'Netherlands', 'Belgium', 'Switzerland', 'Austria', 'Poland', 'Sweden'],
  },
  { zone: 'America/New_York', label: 'US and Canada, Eastern (New York, Toronto)', countries: [] },
  { zone: 'America/Chicago', label: 'US and Canada, Central (Chicago, Dallas)', countries: [] },
  { zone: 'America/Denver', label: 'US and Canada, Mountain (Denver)', countries: [] },
  { zone: 'America/Los_Angeles', label: 'US and Canada, Pacific (Los Angeles, Vancouver)', countries: [] },
  { zone: 'America/Mexico_City', label: 'Mexico (Mexico City)', short: 'CST', countries: [] },
  { zone: 'America/Sao_Paulo', label: 'Brazil (São Paulo)', short: 'BRT', countries: [] },
  { zone: 'America/Argentina/Buenos_Aires', label: 'Argentina', short: 'ART', countries: ['Argentina'] },
  { zone: 'America/Santiago', label: 'Chile', countries: [] },
  { zone: 'America/Bogota', label: 'Colombia', short: 'COT', countries: ['Colombia'] },
  { zone: 'America/Lima', label: 'Peru', short: 'PET', countries: ['Peru'] },
]

/** The time zone of a country where one is a safe guess. '' for the rest, such as the United States. */
export const zoneOfCountry = (country: string | null) =>
  TIMEZONES.find((t) => country !== null && t.countries.includes(country))?.zone ?? ''

/** How far ahead of UTC the zone is at that moment, in milliseconds. Without a zone: the visitor's. */
function offsetAt(at: number, timeZone?: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at)
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute')) - at
}

/** The moment the clock at the venue shows this date and time. */
function momentOf(date: string, time: string, zone: string) {
  const asUtc = Date.parse(`${date}T${time.slice(0, 5)}:00Z`)
  return asUtc - offsetAt(asUtc - offsetAt(asUtc, zone), zone)
}

/** "PHT", or whatever the zone is called on that date, such as EST or EDT. */
export function zoneName(date: string, time: string, zone: string) {
  const known = TIMEZONES.find((t) => t.zone === zone)?.short
  if (known) return known
  try {
    const at = momentOf(date, time, zone)
    // Each kind of English knows the names used in its own part of the world.
    const names = ['en-US', 'en-GB', 'en-AU', 'en-NZ'].map(
      (locale) =>
        new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: 'short' })
          .formatToParts(at)
          .find((p) => p.type === 'timeZoneName')?.value ?? '',
    )
    return names.find((n) => /^[A-Z]+$/.test(n)) ?? names[0]
  } catch {
    return '' // a zone this browser doesn't know
  }
}

/** The same moment on the visitor's own clock, or null when their clock agrees with the venue's. */
export function visitorTime(date: string, time: string, zone: string) {
  try {
    const at = momentOf(date, time, zone)
    if (offsetAt(at) === offsetAt(at, zone)) return null
    const local = new Date(at)
    const sameDay = local.toLocaleDateString('en-CA') === date
    return local.toLocaleString('en', {
      hour: 'numeric',
      minute: '2-digit',
      ...(!sameDay && { month: 'short', day: 'numeric' }),
    })
  } catch {
    return null
  }
}
