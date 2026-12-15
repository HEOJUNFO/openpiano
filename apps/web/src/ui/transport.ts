import type { Score } from '@openpiano/score'
import { button, el, input, labelTime } from './dom'

export interface Timeline {
  setTime(seconds: number): void
  load(score: Score): void
}

/** Show the play position on the thin line of the timeline. */
export function createTimeline(): Timeline {
  let duration = 0
  let totalLabel = ''
  let lastSecond = -1
  let lastPercent = ''
  const seek = input('seek')
  const track = seek.parentElement!
  const elapsed = el('elapsed')
  const total = el('total')
  const tip = el('hoverTime')

  function setTime(t: number) {
    if (!duration) return
    const sec = Math.floor(Math.max(0, t))
    if (sec !== lastSecond) {
      lastSecond = sec
      const label = labelTime(t)
      elapsed.textContent = label
      seek.setAttribute('aria-valuetext', label + ' of ' + totalLabel)
    }
    seek.value = String(t)
    const pct = (Math.min(1, t / duration) * 100).toFixed(2) + '%'
    if (pct !== lastPercent) {
      lastPercent = pct
      track.style.setProperty('--p', pct)
    }
  }

  seek.onpointermove = (e) => {
    if (seek.clientWidth <= 0) return
    const pos = Math.max(0, Math.min(1, e.offsetX / seek.clientWidth))
    tip.hidden = false
    tip.style.left = pos * 100 + '%'
    tip.textContent = labelTime(pos * Number(seek.max))
  }
  seek.onpointerleave = () => (tip.hidden = true)
  seek.onpointerup = () => (tip.hidden = true)

  return {
    setTime,
    load(score: Score) {
      duration = score.duration
      totalLabel = labelTime(duration)
      lastSecond = -1
      lastPercent = ''
      seek.max = String(duration)
      total.textContent = totalLabel
      setTime(0)
    },
  }
}

/** Close a popover whenever pointer input or focus moves outside its container. */
export function onOutsideInteraction(container: HTMLElement, close: () => void) {
  document.addEventListener('pointerdown', (e) => {
    if (!container.contains(e.target as Node)) close()
  })
  document.addEventListener('focusin', (e) => {
    if (!container.contains(e.target as Node)) close()
  })
}

/** Open and close a panel from its button. A click or focus outside the pair closes it. */
export function bindPopover(triggerId: string, panelId: string): (restoreFocus?: boolean) => void {
  const toggle = button(triggerId)
  const panel = el(panelId)
  const items = () => [...panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]

  function close(focus = false) {
    if (panel.hidden) return
    panel.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    if (focus) toggle.focus({ preventScroll: true })
  }

  toggle.onclick = () => {
    if (!panel.hidden) return close()
    // Hydrate deferred preview thumbnails the first time the popover opens.
    for (const img of panel.querySelectorAll<HTMLImageElement>('img[data-src]')) {
      img.src = img.dataset.src!
      delete img.dataset.src
    }
    panel.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    const current =
      panel.querySelector<HTMLButtonElement>('button[aria-checked="true"]:not(:disabled)') ??
      items()[0]
    current?.focus({ preventScroll: true })
  }
  onOutsideInteraction(toggle.parentElement!, () => close())
  panel.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      close(true)
      e.preventDefault()
    }
    if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'ArrowRight' ||
      e.key === 'ArrowLeft'
    ) {
      e.preventDefault()
      const all = items()
      if (!all.length) return
      const index = all.findIndex((b) => b === document.activeElement)
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1
      const next = all[((index < 0 ? 0 : index) + all.length + step) % all.length]
      next.focus()
    }
  }
  return close
}

/** Fill a group with one radio button for each item. Returns a pure DOM updater for the active key. */
export function createRadioGroup<T extends string>(
  groupId: string,
  items: Record<T, string>,
  initial: T,
  onSelect: (key: T) => void,
  preview?: (key: T) => string,
): (key: T | undefined) => void {
  const rows: HTMLButtonElement[] = []
  const set = (key: T | undefined) => {
    let matched = false
    for (const b of rows) {
      const checked = key !== undefined && b.dataset.key === key
      if (checked) matched = true
      b.setAttribute('aria-checked', String(checked))
      b.tabIndex = checked ? 0 : -1
    }
    if (!matched && rows[0]) rows[0].tabIndex = 0
  }

  for (const key of Object.keys(items) as T[]) {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.key = key
    b.setAttribute('role', 'radio')
    if (preview) {
      const src = preview(key)
      if (src) {
        const thumb = new Image()
        thumb.alt = ''
        thumb.loading = 'lazy'
        thumb.decoding = 'async'
        thumb.dataset.src = src
        b.append(thumb)
      } else {
        const tile = document.createElement('span')
        tile.className = 'film-preview'
        const icon = document.createElement('i')
        icon.dataset.lucide = 'clapperboard'
        tile.append(icon)
        b.append(tile)
        b.title = 'Change cameras with the music'
      }
    }
    b.append(items[key])
    b.onclick = () => onSelect(key)
    rows.push(b)
    el(groupId).append(b)
  }
  set(initial)
  return set
}
