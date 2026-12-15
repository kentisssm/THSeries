import { MAX_YEAR, MIN_YEAR, MONTHS } from '../lib/constants'
import { daysInMonth } from '../lib/format'

/** As typed in the form: '' when not set. */
export interface DateParts {
  year: string
  month: string
  day: string
}

// Without a year yet, February offers 29 days.
const daysIn = ({ year, month }: DateParts) => (month ? daysInMonth(Number(year) || 2024, Number(month)) : 0)
/** The day goes blank if the month doesn't have it, such as February 30. */
export const dayOf = (date: DateParts) => (Number(date.day) <= daysIn(date) ? date.day : '')

/** Splits a YYYY-MM-DD date into its boxes. */
export function partsOf(date: string): DateParts {
  const [year, month, day] = date.split('-')
  return { year, month: String(Number(month)), day: String(Number(day)) }
}

/** A date as Month, Day and Year boxes. */
export function DateFields({
  id,
  legend,
  hint,
  labelPrefix = '',
  value,
  onChange,
  yearRequired = false,
  minYear = MIN_YEAR,
  maxYear = MAX_YEAR,
}: {
  id: string
  legend: string
  hint?: string
  /** Tells screen readers which date a box belongs to. */
  labelPrefix?: string
  value: DateParts
  onChange: (value: DateParts) => void
  yearRequired?: boolean
  minYear?: number
  maxYear?: number
}) {
  const name = (part: string) => (labelPrefix ? labelPrefix + part.toLowerCase() : undefined)
  return (
    <fieldset className="col-span-2 min-w-0">
      <legend className="label">
        {legend} {hint && <span className="font-normal text-muted">{hint}</span>}
      </legend>
      <div className="grid grid-cols-[1.5fr_1fr_1fr] gap-x-3">
        <div>
          <label htmlFor={`${id}-month`} className="mb-1 block text-sm text-muted">
            Month
          </label>
          <select
            id={`${id}-month`}
            aria-label={name('Month')}
            className="field"
            value={value.month}
            onChange={(e) => onChange({ ...value, month: e.target.value })}
          >
            <option value="">Not set</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-day`} className="mb-1 block text-sm text-muted">
            Day
          </label>
          <select
            id={`${id}-day`}
            aria-label={name('Day')}
            className="field disabled:opacity-50"
            disabled={!value.month}
            title={value.month ? undefined : 'Pick a month first'}
            value={dayOf(value)}
            onChange={(e) => onChange({ ...value, day: e.target.value })}
          >
            <option value="">{value.month ? 'Not set' : '–'}</option>
            {Array.from({ length: daysIn(value) }, (_, i) => (
              <option key={i}>{i + 1}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-year`} className="mb-1 block text-sm text-muted">
            Year
          </label>
          <input
            id={`${id}-year`}
            aria-label={name('Year')}
            className="field"
            type="number"
            inputMode="numeric"
            required={yearRequired}
            min={minYear}
            max={maxYear}
            value={value.year}
            onChange={(e) => onChange({ ...value, year: e.target.value })}
          />
        </div>
      </div>
    </fieldset>
  )
}
