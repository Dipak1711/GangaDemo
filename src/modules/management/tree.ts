/** Records inside records: shows a flat list as a tree and offers only valid parents. */
export const MAX_DEPTH = 4

export type Node<T> = T & { depth: number }

/** Parents first, each followed by its children; an item whose parent is not in the list is shown at the top. */
export function inTree<T extends { id: string }>(rows: T[], parentOf: (r: T) => string | null | undefined, order?: (a: T, b: T) => number): Array<Node<T>> {
  const ids = new Set(rows.map((r) => r.id))
  const sorted = order ? [...rows].sort(order) : rows
  const kids = new Map<string | null, T[]>()
  for (const r of sorted) {
    const p = parentOf(r)
    const key = p && ids.has(p) ? p : null
    kids.set(key, [...(kids.get(key) ?? []), r])
  }
  const out: Array<Node<T>> = []
  const walk = (key: string | null, depth: number, seen: Set<string>) => {
    for (const r of kids.get(key) ?? []) {
      if (seen.has(r.id)) continue
      out.push({ ...r, depth })
      walk(r.id, depth + 1, new Set(seen).add(r.id))
    }
  }
  walk(null, 0, new Set())
  return out
}

/** Items that can be chosen as the parent of `selfId`: not itself, not one of its own sub-items, and not too deep. */
export function parentChoices<T extends { id: string }>(rows: T[], parentOf: (r: T) => string | null | undefined, label: (r: T) => string, selfId?: string): Array<[string, string]> {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const depthOf = (id: string) => { let d = 1; let cur = parentOf(byId.get(id)!); const seen = new Set([id]); while (cur && byId.has(cur) && !seen.has(cur)) { seen.add(cur); d += 1; cur = parentOf(byId.get(cur)!) } return d }
  const below = (id: string): number => Math.max(0, ...rows.filter((r) => parentOf(r) === id).map((r) => 1 + below(r.id)))
  const own = selfId ? below(selfId) : 0
  const descendants = new Set<string>()
  const collect = (id: string) => { for (const r of rows) if (parentOf(r) === id && !descendants.has(r.id)) { descendants.add(r.id); collect(r.id) } }
  if (selfId) collect(selfId)
  return inTree(rows, parentOf)
    .filter((r) => r.id !== selfId && !descendants.has(r.id) && depthOf(r.id) + 1 + own <= MAX_DEPTH)
    .map((r) => [r.id, `${'— '.repeat(r.depth)}${label(r)}`])
}

export const indent = (depth: number) => ({ paddingLeft: `${depth * 18}px` })
