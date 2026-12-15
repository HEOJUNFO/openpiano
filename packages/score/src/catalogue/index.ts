import classics from './classics.json'

export interface Piece {
  /** The path of the MIDI file below `public/music`. */
  path: string
  /** The full name of the composer. */
  composer: string
  title: string
  /** The length in seconds, with the last release. */
  seconds: number
  /** The creator of the MIDI sequence. */
  author: string
  /** The canonical source page of the MIDI file. */
  source: string
  /** The short license name (e.g. `CC BY-SA 3.0 DE`). */
  license: string
  /** The canonical URL of the license text. */
  licenseUrl: string
}

const music = (import.meta.env?.BASE_URL ?? '/') + 'music/'

/** The classical pieces, in the order of the composers. */
export const pieces: Piece[] = classics

/** The paths of very well-known pieces. The player starts with one of them. */
export const popular: readonly string[] = [
  'classics/041.mid', // Beethoven: Für Elise
  'classics/029.mid', // Beethoven: Moonlight Sonata, first movement
  'classics/141.mid', // Debussy: Clair de lune
  'classics/088.mid', // Chopin: Nocturne in D-flat major, Op. 27 No. 2
  'classics/015.mid', // Bach: Prelude and Fugue in C major, WTC Book 1 No. 1, BWV 846
  'classics/231.mid', // Mozart: Sonata in A major, K. 331: III. Alla turca
  'classics/192.mid', // Liszt: Liebestraum No. 3
  'classics/303.mid', // Schumann: Kinderszenen, Op. 15 No. 7: Träumerei
  'classics/121.mid', // Chopin: Fantaisie-Impromptu in C-sharp minor, Op. 66
  'classics/103.mid', // Chopin: Prelude in D-flat major, Op. 28 No. 15 (Raindrop)
  'classics/195.mid', // Liszt: La Campanella
  'classics/080.mid', // Chopin: Ballade No. 1 in G minor, Op. 23
  'classics/252.mid', // Rachmaninoff: Prelude in C-sharp minor, Op. 3 No. 2
  'classics/286.mid', // Schubert: Impromptu in G-flat major, Op. 90 No. 3, D. 899
]

/**
 * The piece that the player shows at the start: one of the popular pieces.
 * `chance` is a number from 0 to 1, where 1 is not included.
 */
export function firstPiece(chance = Math.random()): Piece {
  const path = popular[Math.min(Math.floor(chance * popular.length), popular.length - 1)]
  return pieces.find((piece) => piece.path === path) ?? pieces[0]
}

export const pieceUrl = (piece: Piece) => music + piece.path

/** Short numeric ID of a built-in classical piece (e.g. `"041"` from `"classics/041.mid"`). */
export const pieceId = (piece: Pick<Piece, 'path'>) => piece.path.replace(/^classics\/|\.mid$/g, '')

/** Look up a piece by either full path (`"classics/041.mid"`), short ID (`"041"`), or slug (`"041-fur-elise"`). */
export function findPiece(catalogue: readonly Piece[], idOrPath: string): Piece | undefined {
  const key = idOrPath.trim()
  if (!key) return undefined
  const direct = catalogue.find((p) => p.path === key || p.path === `classics/${key}.mid`)
  if (direct) return direct
  const slugId = /^(\d{3})(?:-|$)/.exec(key)?.[1]
  if (slugId) return catalogue.find((p) => p.path === `classics/${slugId}.mid`)
  return undefined
}

/** Stable URL-safe slug for a built-in piece (e.g. `"041-fur-elise"`). */
export function pieceSlug(piece: Pick<Piece, 'path' | 'title'>): string {
  const id = pieceId(piece)
  const words = normalizeSearchText(piece.title).split(' ').filter(Boolean)
  let slug = ''
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word
    if (next.length > 52 && slug) break
    slug = next
  }
  return slug ? `${id}-${slug}` : id
}

/** Canonical deep-link pathname for a built-in piece (e.g. `"/piece/041-fur-elise"`). */
export const piecePath = (piece: Pick<Piece, 'path' | 'title'>): string =>
  `/piece/${pieceSlug(piece)}`

/** Resolve a deep-linked piece from a URL pathname (`/piece/041-fur-elise`) or query (`?piece=041`). */
export function findPieceFromLocation(
  catalogue: readonly Piece[],
  loc: { pathname: string; search: string },
): Piece | undefined {
  const pathMatch = /^\/piece\/([^/?#]+)\/?$/.exec(loc.pathname)
  if (pathMatch) {
    try {
      const found = findPiece(catalogue, decodeURIComponent(pathMatch[1]))
      if (found) return found
    } catch {
      // Ignore malformed percent-encoding.
    }
  }
  const params = new URLSearchParams(loc.search)
  const queryId = params.get('piece') ?? params.get('p')
  return queryId ? findPiece(catalogue, queryId) : undefined
}

/** Remove accents and punctuation so that "albeniz op 165" finds "Albéniz, Op. 165". */
export const normalizeSearchText = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Filter pieces where every normalized query token appears in composer or title. */
export function searchPieces(catalogue: readonly Piece[], query: string): Piece[] {
  const tokens = normalizeSearchText(query).split(' ').filter(Boolean)
  if (!tokens.length) return [...catalogue]
  return catalogue.filter((piece) => {
    const haystack = normalizeSearchText(piece.composer + ' ' + piece.title)
    return tokens.every((token) => haystack.includes(token))
  })
}
