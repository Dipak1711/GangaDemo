import { useId, useLayoutEffect, useRef, type KeyboardEvent, type Ref, type TextareaHTMLAttributes } from 'react'
import { Field, Input, Select, Textarea } from '@/components/ui/Form'
import { COUNTRIES, DEFAULT_COUNTRY, districtsOf, postalError, postalLabel, statesOf, talukasOf } from '@/lib/locations'
import { cn } from '@/lib/utils'

export interface AddressValue {
  country: string
  state: string
  district: string
  taluka: string
  city: string
  pincode: string
  line1: string
  line2: string
}
export type AddressPart = keyof AddressValue
export type AddressErrors = Partial<Record<AddressPart, string>>

export const EMPTY_ADDRESS: AddressValue = { country: DEFAULT_COUNTRY, state: '', district: '', taluka: '', city: '', pincode: '', line1: '', line2: '' }

const LABELS: Record<AddressPart, string> = {
  country: 'Country', state: 'State', district: 'District', taluka: 'Taluka', city: 'City / Village', pincode: 'Pincode', line1: 'Address line 1', line2: 'Address line 2',
}

/* ------------------------------------------------------------------ */
/* Mapping to and from records whose fields are named differently      */
/* ------------------------------------------------------------------ */

/** Which record field holds each address part. Parts left out are not shown. */
export type AddressKeyMap = Partial<Record<AddressPart, string>>

export function readAddress(record: Record<string, unknown>, keys: AddressKeyMap): AddressValue {
  const out = { ...EMPTY_ADDRESS, country: '' }
  for (const [part, key] of Object.entries(keys) as Array<[AddressPart, string]>) out[part] = String(record[key] ?? '')
  // Records saved before a country was kept are Indian addresses.
  if ('country' in keys && !out.country.trim()) out.country = DEFAULT_COUNTRY
  return out
}

/** The record fields to change so the record holds `address`. */
export function writeAddress(address: AddressValue, keys: AddressKeyMap): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [part, key] of Object.entries(keys) as Array<[AddressPart, string]>) out[key] = address[part]
  return out
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export function validateAddress(address: AddressValue, required: AddressPart[] = []): AddressErrors {
  const errors: AddressErrors = {}
  for (const part of required) if (!address[part]?.trim()) errors[part] = `${part === 'pincode' ? postalLabel(address.country) : LABELS[part]} is required.`
  const states = statesOf(address.country)
  if (address.state && states.length && !states.includes(address.state)) errors.state = `Choose a state in ${address.country}.`
  const districts = districtsOf(address.country, address.state)
  if (address.district && districts.length && !districts.includes(address.district)) errors.district = `Choose a district in ${address.state}.`
  const postal = postalError(address.country, address.pincode)
  if (postal) errors.pincode = postal
  return errors
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

/** Keeps a saved value selectable even when it is no longer in the list, so opening an old record never loses it. */
function withSaved(list: string[], value: string): string[] {
  return value && !list.includes(value) ? [...list, value] : list
}

/** A textarea that grows with its content up to `maxRows`, then scrolls instead of clipping. */
export function GrowingTextarea({ value, maxRows = 5, className, ref: outerRef, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; maxRows?: number; invalid?: boolean; ref?: Ref<HTMLTextAreaElement> }) {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const css = getComputedStyle(el)
    const border = el.offsetHeight - el.clientHeight
    const max = (parseFloat(css.lineHeight) || 20) * maxRows + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) + border
    const needed = el.scrollHeight + border
    el.style.height = `${Math.min(needed, max)}px`
    el.style.overflowY = needed > max ? 'auto' : 'hidden'
  }, [value, maxRows])
  const setRef = (el: HTMLTextAreaElement | null) => {
    ref.current = el
    if (typeof outerRef === 'function') outerRef(el)
    else if (outerRef) (outerRef as { current: HTMLTextAreaElement | null }).current = el
  }
  return <Textarea {...rest} ref={setRef} rows={1} value={value} className={cn('min-h-9! resize-none py-[7px]! leading-[20px]! [overflow-wrap:anywhere]', className)} />
}

export interface CascadingAddressFieldsProps {
  value: AddressValue
  onChange: (next: AddressValue) => void
  errors?: AddressErrors
  /** Parts marked with a required asterisk. Validation itself is done with validateAddress. */
  required?: AddressPart[]
  /** Parts the record doesn't have; they are not shown. */
  hide?: AddressPart[]
  disabled?: boolean
  className?: string
}

/**
 * Standard address block:
 *   Country | State
 *   District | Taluka
 *   City / Village | Pincode
 *   Address line 1 | Address line 2
 * Each level only offers choices that belong to the level above it.
 */
export function CascadingAddressFields({ value, onChange, errors = {}, required = [], hide = [], disabled, className }: CascadingAddressFieldsProps) {
  const uid = useId()
  const line2Ref = useRef<HTMLTextAreaElement>(null)
  const show = (part: AddressPart) => !hide.includes(part)
  const req = (part: AddressPart) => required.includes(part)
  const set = (patch: Partial<AddressValue>) => onChange({ ...value, ...patch })

  const states = statesOf(value.country)
  const districts = districtsOf(value.country, value.state)
  const talukas = talukasOf(value.country, value.state, value.district)
  const postal = postalLabel(value.country)
  const isIndia = value.country === 'India'

  const onLine1Key = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter moves on to line 2 (Shift+Enter still starts a new line here).
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || !show('line2')) return
    event.preventDefault()
    const next = line2Ref.current
    if (!next) return
    next.focus()
    next.setSelectionRange(next.value.length, next.value.length)
  }

  return (
    <div className={cn('grid grid-cols-1 items-start gap-x-4 gap-y-4 sm:grid-cols-2', className)}>
      {/* Row 1 */}
      {show('country') ? (
        <Field label="Country" required={req('country')} error={errors.country}>
          <Select value={value.country} disabled={disabled} invalid={Boolean(errors.country)} onChange={(e) => set({ country: e.target.value, state: '', district: '', taluka: '' })}>
            {!value.country ? <option value="">Select country…</option> : null}
            {withSaved(COUNTRIES, value.country).map((c) => <option key={c} value={c}>{COUNTRIES.includes(c) ? c : `${c} (saved)`}</option>)}
          </Select>
        </Field>
      ) : null}
      {show('state') ? (
        <Field label="State" required={req('state')} error={errors.state} hint={!value.country ? 'Choose a country first' : undefined}>
          {states.length || !value.country ? (
            <Select value={value.state} disabled={disabled || !value.country} invalid={Boolean(errors.state)} onChange={(e) => set({ state: e.target.value, district: '', taluka: '' })}>
              <option value="">Select state…</option>
              {withSaved(states, value.state).map((s) => <option key={s} value={s}>{states.includes(s) ? s : `${s} (not in ${value.country})`}</option>)}
            </Select>
          ) : (
            <Input value={value.state} disabled={disabled} invalid={Boolean(errors.state)} onChange={(e) => set({ state: e.target.value })} placeholder="Type state / province" autoComplete="address-level1" />
          )}
        </Field>
      ) : null}

      {/* Row 2 */}
      {show('district') ? (
        <Field label="District" required={req('district')} error={errors.district} hint={!value.state ? 'Choose a state first' : !districts.length ? 'Type the district' : undefined}>
          {districts.length ? (
            <Select value={value.district} disabled={disabled} invalid={Boolean(errors.district)} onChange={(e) => set({ district: e.target.value, taluka: '' })}>
              <option value="">Select district…</option>
              {withSaved(districts, value.district).map((d) => <option key={d} value={d}>{districts.includes(d) ? d : `${d} (not in ${value.state})`}</option>)}
            </Select>
          ) : (
            <Input value={value.district} disabled={disabled || !value.state} invalid={Boolean(errors.district)} onChange={(e) => set({ district: e.target.value })} placeholder={value.state ? 'Type district' : '—'} autoComplete="off" />
          )}
        </Field>
      ) : null}
      {show('taluka') ? (
        <Field label="Taluka" required={req('taluka')} error={errors.taluka} hint={talukas.length ? 'Pick from the list or type' : undefined}>
          <Input value={value.taluka} disabled={disabled || !value.district} invalid={Boolean(errors.taluka)} onChange={(e) => set({ taluka: e.target.value })} placeholder={value.district ? (talukas.length ? 'Select or type taluka' : 'Type taluka') : '—'} list={talukas.length ? `${uid}-talukas` : undefined} autoComplete="off" />
          {talukas.length ? <datalist id={`${uid}-talukas`}>{talukas.map((t) => <option key={t} value={t} />)}</datalist> : null}
        </Field>
      ) : null}

      {/* Row 3 */}
      {show('city') ? (
        <Field label="City / Village" required={req('city')} error={errors.city}>
          <Input value={value.city} disabled={disabled} invalid={Boolean(errors.city)} onChange={(e) => set({ city: e.target.value })} placeholder="City, town or village" list={talukas.length ? `${uid}-cities` : undefined} autoComplete="address-level2" />
          {talukas.length ? <datalist id={`${uid}-cities`}>{talukas.map((t) => <option key={t} value={t.replace(/ City$/, '')} />)}</datalist> : null}
        </Field>
      ) : null}
      {show('pincode') ? (
        <Field label={postal} required={req('pincode')} error={errors.pincode}>
          <Input
            value={value.pincode}
            disabled={disabled}
            invalid={Boolean(errors.pincode)}
            onChange={(e) => set({ pincode: isIndia ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value.slice(0, 10) })}
            inputMode={isIndia || value.country === 'United States' ? 'numeric' : 'text'}
            placeholder={isIndia ? '6-digit pincode' : value.country === 'United States' ? '12345' : 'Postal code'}
            autoComplete="postal-code"
          />
        </Field>
      ) : null}

      {/* Row 4 */}
      {show('line1') ? (
        <Field label="Address line 1" required={req('line1')} error={errors.line1} hint={show('line2') ? 'Enter moves to line 2 · Shift+Enter adds a line here' : undefined}>
          <GrowingTextarea value={value.line1} disabled={disabled} invalid={Boolean(errors.line1)} onChange={(e) => set({ line1: e.target.value })} onKeyDown={onLine1Key} placeholder="Building, plot, street" autoComplete="address-line1" enterKeyHint="next" />
        </Field>
      ) : null}
      {show('line2') ? (
        <Field label="Address line 2" required={req('line2')} error={errors.line2}>
          <GrowingTextarea ref={line2Ref} value={value.line2} disabled={disabled} invalid={Boolean(errors.line2)} onChange={(e) => set({ line2: e.target.value })} placeholder="Area, landmark (optional)" autoComplete="address-line2" />
        </Field>
      ) : null}
    </div>
  )
}
