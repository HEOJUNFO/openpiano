import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  findPiece,
  findPieceFromLocation,
  firstPiece,
  piecePath,
  pieces,
  pieceSlug,
  popular,
} from '../src/catalogue/index'
import { parseMidi } from '../src/midi/parse'

test('Each built-in piece has a MIDI file with notes and the listed length', () => {
  for (const piece of pieces) {
    const bytes = readFileSync(new URL('../../../public/music/' + piece.path, import.meta.url))
    const score = parseMidi(Uint8Array.from(bytes).buffer, piece.path)
    assert.ok(score.notes.length > 20, piece.title + ' has too few notes.')
    assert.equal(score.warnings.length, 0, piece.title + ' has MIDI warnings.')
    assert.equal(
      Math.floor(score.duration),
      piece.seconds,
      piece.title + ' has a different length.',
    )
  }
})

test('The catalogue has only the classical pieces and lists each piece one time', () => {
  assert.equal(pieces.length, 332)
  assert.equal(new Set(pieces.map((p) => p.path)).size, pieces.length)
  assert.equal(new Set(pieces.map((p) => p.composer + p.title)).size, pieces.length)
  for (const piece of pieces) {
    assert.match(piece.path, /^classics\/\d{3}\.mid$/)
    assert.ok(piece.composer && piece.title)
  }
})

test('Each built-in piece records open-license attribution and matches LICENSES.tsv', () => {
  const ledgerLines = readFileSync(
    new URL('../../../public/music/classics/LICENSES.tsv', import.meta.url),
    'utf8',
  )
    .trim()
    .split('\n')
    .slice(1)
  assert.equal(ledgerLines.length, pieces.length)
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]
    assert.ok(piece.author, piece.path + ' is missing author')
    assert.match(piece.source, /^https?:\/\//, piece.path + ' has invalid source URL')
    assert.ok(piece.license, piece.path + ' is missing license')
    assert.match(piece.licenseUrl, /^https?:\/\//, piece.path + ' has invalid license URL')
    const [path, , composer, title, author, source, license, licenseUrl] =
      ledgerLines[i].split('\t')
    assert.deepEqual(
      { path, composer, title, author, source, license, licenseUrl },
      {
        path: piece.path,
        composer: piece.composer,
        title: piece.title,
        author: piece.author,
        source: piece.source,
        license: piece.license,
        licenseUrl: piece.licenseUrl,
      },
    )
  }
})

test('Each composer has one continuous group', () => {
  const seen = new Set<string>()
  let last = ''
  for (const { composer } of pieces) {
    if (composer === last) continue
    assert.ok(!seen.has(composer), composer + ' has two groups.')
    seen.add(composer)
    last = composer
  }
  assert.equal(seen.size, 25)
})

test('Each popular piece is in the catalogue with the expected title', () => {
  const titles = popular.map((path) => pieces.find((piece) => piece.path === path)?.title)
  assert.deepEqual(titles, [
    'Für Elise',
    'Moonlight Sonata, Op. 27 No. 2: I. Adagio sostenuto',
    'Clair de lune',
    'Nocturne in D-flat major, Op. 27 No. 2',
    'Prelude and Fugue in C major, WTC Book 1 No. 1, BWV 846',
    'Sonata in A major, K. 331: III. Alla turca',
    'Liebestraum No. 3',
    'Kinderszenen, Op. 15 No. 7: Träumerei',
    'Fantaisie-Impromptu in C-sharp minor, Op. 66',
    'Prelude in D-flat major, Op. 28 No. 15 (Raindrop)',
    'La Campanella',
    'Ballade No. 1 in G minor, Op. 23',
    'Prelude in C-sharp minor, Op. 3 No. 2',
    'Impromptu in G-flat major, Op. 90 No. 3, D. 899',
  ])
  assert.equal(new Set(popular).size, popular.length)
})

test('The first piece is a popular piece for each random number', () => {
  assert.equal(firstPiece(0).path, popular[0])
  assert.equal(firstPiece(0.5).path, popular[popular.length / 2])
  assert.equal(firstPiece(0.999999).path, popular.at(-1))
  // A random number is less than 1. The limit must not give a path out of the list.
  assert.equal(firstPiece(1).path, popular.at(-1))
  const seen = new Set<string>()
  for (let i = 0; i < 200; i++) {
    const piece = firstPiece()
    assert.ok(popular.includes(piece.path))
    seen.add(piece.path)
  }
  assert.ok(seen.size > 1, 'The choice is always the same piece.')
})

test('Each built-in piece has a unique deep-link slug that round-trips via path and query', () => {
  const slugs = new Set<string>()
  for (const piece of pieces) {
    const slug = pieceSlug(piece)
    assert.match(slug, /^\d{3}-[a-z0-9-]+$/, slug)
    slugs.add(slug)
    const path = piecePath(piece)
    assert.equal(findPieceFromLocation(pieces, { pathname: path, search: '' })?.path, piece.path)
  }
  assert.equal(slugs.size, pieces.length)

  const elise = findPiece(pieces, '041')!
  assert.equal(piecePath(elise), '/piece/041-fur-elise')
  assert.equal(
    findPieceFromLocation(pieces, { pathname: '/piece/041', search: '' })?.path,
    'classics/041.mid',
  )
  assert.equal(
    findPieceFromLocation(pieces, { pathname: '/', search: '?piece=141' })?.path,
    'classics/141.mid',
  )
  assert.equal(
    findPieceFromLocation(pieces, { pathname: '/', search: '?p=141-clair-de-lune' })?.path,
    'classics/141.mid',
  )
  assert.equal(findPieceFromLocation(pieces, { pathname: '/piece/999', search: '' }), undefined)
})
