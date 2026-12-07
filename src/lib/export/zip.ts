/**
 * A small ZIP writer, the container of an .xlsx file. Entries are stored
 * uncompressed, as the text parts are tiny.
 */

export interface ZipEntry {
  name: string
  data: Uint8Array
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Little-endian record: each field is [value, bytes]. */
function record(fields: Array<[number, 2 | 4]>): Uint8Array {
  const out = new Uint8Array(fields.reduce((sum, [, size]) => sum + size, 0))
  const view = new DataView(out.buffer)
  let at = 0
  for (const [value, size] of fields) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  return out
}

export function createZip(entries: ZipEntry[], type: string): Blob {
  const now = new Date()
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const parts: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name)
    const crc = crc32(entry.data)
    const size = entry.data.length
    // Version 20, flag 0x0800 = file names are UTF-8, method 0 = stored.
    const local = record([[0x04034b50, 4], [20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2], [crc, 4], [size, 4], [size, 4], [name.length, 2], [0, 2]])
    parts.push(local, name, entry.data)
    directory.push(
      record([[0x02014b50, 4], [20, 2], [20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2], [crc, 4], [size, 4], [size, 4], [name.length, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]),
      name,
    )
    offset += local.length + name.length + size
  }

  const directorySize = directory.reduce((sum, p) => sum + p.length, 0)
  const end = record([[0x06054b50, 4], [0, 2], [0, 2], [entries.length, 2], [entries.length, 2], [directorySize, 4], [offset, 4], [0, 2]])
  return new Blob([...parts, ...directory, end] as BlobPart[], { type })
}
