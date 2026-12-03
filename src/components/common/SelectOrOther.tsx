import { useState } from 'react'
import { Field, Input, Select } from '@/components/ui/Form'
import { cn } from '@/lib/utils'

const OTHER = '__other__'

export interface SelectOrOtherProps {
  value: string
  onChange: (next: string) => void
  /** The predefined choices; current `value` outside this list is treated as "Other" automatically. */
  options: Array<{ value: string; label: string }>
  otherLabel?: string
  placeholder?: string
  inputPlaceholder?: string
  invalid?: boolean
  disabled?: boolean
  maxLength?: number
  className?: string
}

/**
 * A drop-down of predefined choices plus an "Other" option that reveals a free-text
 * box. A saved value that isn't in the list (an older record, or imported data)
 * is shown in Other mode automatically, with its text kept rather than cleared.
 */
export function SelectOrOther({
  value, onChange, options, otherLabel = 'Other (type a name)…', placeholder = 'Select…', inputPlaceholder = 'Type a name',
  invalid, disabled, maxLength = 60, className,
}: SelectOrOtherProps) {
  const known = options.some((o) => o.value === value)
  // Once the person picks "Other" deliberately, stay in Other mode even while they type
  // (their first keystroke would otherwise still not match any option and the UI would be stable anyway,
  // but this also covers the moment the field holds '' right after picking Other).
  const [forcedOther, setForcedOther] = useState(false)
  const isOther = forcedOther || (value !== '' && !known)
  const selectValue = isOther ? OTHER : value

  return (
    <div className={cn('flex flex-col gap-2 sm:flex-row sm:items-start', className)}>
      <Select
        aria-label={isOther ? `${otherLabel} selector` : undefined}
        value={selectValue}
        disabled={disabled}
        invalid={invalid && !isOther}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setForcedOther(true)
            onChange('')
          } else {
            setForcedOther(false)
            onChange(e.target.value)
          }
        }}
        className={isOther ? 'sm:max-w-[48%]' : undefined}
      >
        {!known ? <option value="">{placeholder}</option> : null}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        <option value={OTHER}>{otherLabel}</option>
      </Select>
      {isOther ? (
        <Input
          autoFocus
          value={value}
          disabled={disabled}
          invalid={invalid}
          placeholder={inputPlaceholder}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          className="flex-1"
        />
      ) : null}
    </div>
  )
}

/** Wraps SelectOrOther in a labelled Field, for use as a CrudPage custom field render. */
export function SelectOrOtherField({
  label, required, error, hint, ...rest
}: SelectOrOtherProps & { label: string; required?: boolean; error?: string; hint?: string }) {
  return (
    <Field label={label} required={required} error={error} hint={hint}>
      <SelectOrOther {...rest} invalid={Boolean(error)} />
    </Field>
  )
}
