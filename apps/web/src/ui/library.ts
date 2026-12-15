import { normalizeSearchText } from '@openpiano/score'
import type { Piece } from '@openpiano/score'
import { button, el, input, labelTime } from './dom'

export interface Library {
  /** Mark the piece that plays. A file of the user has no piece. */
  setCurrent(piece?: Piece): void
  /** Open the list, or close it. */
  toggle(): void
  close(): void
}

/**
 * The list of built-in pieces in a panel above the title of the player bar.
 * A click on the title opens the panel. A choice, a click outside or the
 * Escape key closes it.
 */
export function createLibrary(pieces: readonly Piece[], choose: (piece: Piece) => void): Library {
  const panel = el('library')
  const list = el('pieces')
  const find = input('find')
  const title = button('score')
  // A touch screen shows its keyboard when the search field gets the focus.
  const touch = matchMedia('(pointer: coarse)')
  const rows: { piece: Piece; row: HTMLButtonElement; text: string; groupIndex: number }[] = []
  const groups: HTMLElement[] = []
  let current: Piece | undefined
  let built = false

  const shown = () => rows.filter((r) => !r.row.hidden).map((r) => r.row)

  function ensureBuilt() {
    if (built) return
    built = true
    const frag = document.createDocumentFragment()
    let group: HTMLElement | undefined
    let composer: string | undefined
    for (const piece of pieces) {
      if (piece.composer !== composer) {
        composer = piece.composer
        group = document.createElement('section')
        const heading = document.createElement('h3')
        heading.textContent = composer
        group.append(heading)
        groups.push(group)
        frag.append(group)
      }
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'work'
      if (piece === current) row.setAttribute('aria-current', 'true')
      const name = document.createElement('span')
      name.textContent = piece.title
      const length = document.createElement('time')
      length.textContent = labelTime(piece.seconds)
      row.append(name, length)
      row.onclick = (e) => {
        choose(piece)
        // A key press has no click count. The keyboard gets the focus back on the title.
        hide(e.detail === 0)
      }
      group!.append(row)
      rows.push({
        piece,
        row,
        text: normalizeSearchText(piece.composer + ' ' + piece.title),
        groupIndex: groups.length - 1,
      })
    }
    list.append(frag)
    filter()
  }

  function filter() {
    if (!built) return
    const words = normalizeSearchText(find.value).split(' ').filter(Boolean)
    const groupVisible = new Uint16Array(groups.length)
    let count = 0
    for (const r of rows) {
      const hidden = !words.every((word) => r.text.includes(word))
      r.row.hidden = hidden
      if (!hidden) {
        count++
        groupVisible[r.groupIndex]++
      }
    }
    for (let i = 0; i < groups.length; i++) {
      groups[i].hidden = groupVisible[i] === 0
    }
    el('none').hidden = count > 0
    el('count').textContent = words.length ? count + ' of ' + rows.length : rows.length + ' pieces'
    list.scrollTop = 0
  }

  function show() {
    if (!panel.hidden) return
    ensureBuilt()
    panel.hidden = false
    title.setAttribute('aria-expanded', 'true')
    // Put the row of the current piece in the middle of the list.
    const row = rows.find((r) => r.piece === current)?.row
    if (row) list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2
    if (!touch.matches) find.focus({ preventScroll: true })
  }

  function hide(focus = false) {
    if (panel.hidden) return
    panel.hidden = true
    title.setAttribute('aria-expanded', 'false')
    if (focus) title.focus({ preventScroll: true })
    // The next time, the panel shows the full list again.
    if (find.value) {
      find.value = ''
      filter()
    }
  }

  const pair = title.parentElement!
  title.onclick = () => (panel.hidden ? show() : hide())
  document.addEventListener('pointerdown', (e) => {
    if (!pair.contains(e.target as Node)) hide()
  })
  document.addEventListener('focusin', (e) => {
    if (!pair.contains(e.target as Node)) hide()
  })
  find.oninput = filter
  panel.addEventListener('keydown', (e) => {
    // The shortcuts of the player do not apply in the panel.
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      hide(true)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const all = shown()
      const index = all.indexOf(document.activeElement as HTMLButtonElement)
      const next = index + (e.key === 'ArrowDown' ? 1 : -1)
      if (next < 0) find.focus({ preventScroll: true })
      else all[Math.min(next, all.length - 1)]?.focus()
    } else if (e.key === 'Enter' && e.target === find) {
      // The Enter key in the search field plays the first piece that matches.
      e.preventDefault()
      if (find.value) shown()[0]?.click()
    } else if (
      e.key.length === 1 &&
      e.key !== ' ' &&
      e.target !== find &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      // A letter starts a search from any row.
      find.focus({ preventScroll: true })
    }
  })

  return {
    setCurrent(piece) {
      current = piece
      for (const r of rows) {
        if (r.piece === piece) r.row.setAttribute('aria-current', 'true')
        else r.row.removeAttribute('aria-current')
      }
    },
    toggle: () => (panel.hidden ? show() : hide(true)),
    close: () => hide(),
  }
}
