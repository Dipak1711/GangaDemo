/**
 * Sequential codes for master records (BR01, C001, E001, OWN-01 …).
 *
 * The next code is one past the highest number already used with the same
 * prefix, so deleting a record never makes the next code collide with an
 * existing one, and codes typed by hand in another format are simply ignored.
 */

export interface CodeFormat {
  prefix: string
  /** Minimum digits; longer numbers are never cut (BR99 → BR100). */
  pad: number
  /** Between prefix and number, e.g. '-' for OWN-01. */
  separator?: string
}

/** Formats used across the app. Keep existing prefixes stable so saved codes keep counting on. */
export const CODE_FORMATS = {
  branch: { prefix: 'BR', pad: 2 },
  customer: { prefix: 'C', pad: 3 },
  vendor: { prefix: 'V', pad: 3 },
  dealer: { prefix: 'D', pad: 3 },
  employee: { prefix: 'E', pad: 3 },
  owner: { prefix: 'OWN', pad: 2, separator: '-' },
} satisfies Record<string, CodeFormat>

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function formatCode(n: number, { prefix, pad, separator = '' }: CodeFormat): string {
  return `${prefix}${separator}${String(n).padStart(pad, '0')}`
}

/** The number inside a code of this format, or null when the code doesn't match it. */
export function codeNumber(code: string | undefined | null, { prefix, separator = '' }: CodeFormat): number | null {
  if (!code) return null
  const match = new RegExp(`^${escape(prefix)}${escape(separator)}(\\d+)$`, 'i').exec(code.trim())
  return match ? Number(match[1]) : null
}

/** Next free code after every existing one, e.g. nextCode(['BR01', 'BR03'], CODE_FORMATS.branch) → 'BR04'. */
export function nextCode(existing: Iterable<string | undefined | null>, format: CodeFormat): string {
  let max = 0
  for (const code of existing) {
    const n = codeNumber(code, format)
    if (n !== null && n > max) max = n
  }
  return formatCode(max + 1, format)
}
