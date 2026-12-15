import type { Score } from '@openpiano/score'
import { button, el, input, labelTime } from './dom'

export interface Timeline {
  setTime(seconds: number): void
  load(score: Score): void
}

/** Show the play position on the thin line of the timeline. */
export function createTimeline(): Timeline {
  let duration = 0
  const seek = input('seek')
  const track = seek.parentElement!
  const tip = el('hoverTime')

  function setTime(t: number) {
    if (!duration) return
    el('elapsed').textContent = labelTime(t)
    seek.value = String(t)
    seek.setAttribute('aria-valuetext', labelTime(t) + ' of ' + labelTime(duration))
    track.style.setProperty('--p', Math.min(1, t / duration) * 100 + '%')
  }

  seek.onpointermove = (e) => {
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
      seek.max = String(duration)
      el('total').textContent = labelTime(duration)
      setTime(0)
    },
  }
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
    panel.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    items()[0]?.focus({ preventScroll: true })
  }
  document.addEventListener('pointerdown', (e) => {
    if (!toggle.parentElement!.contains(e.target as Node)) close()
  })
  document.addEventListener('focusin', (e) => {
    if (!toggle.parentElement!.contains(e.target as Node)) close()
  })
  panel.onkeydown = (e) => {
    if (e.key === 'Escape') {
      close(true)
      e.preventDefault()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const all = items()
      const index = all.findIndex((b) => b === document.activeElement)
      all[(index + all.length + (e.key === 'ArrowDown' ? 1 : -1)) % all.length].focus()
    }
  }
  return close
}

/** Fill a group with one radio button for each item. Returns a programmatic selector. */
export function createRadioGroup<T extends string>(
  groupId: string,
  items: Record<T, string>,
  initial: T,
  onSelect: (key: T) => void,
  preview?: (key: T) => string,
): (key: T, notify?: boolean) => void {
  const rows: HTMLButtonElement[] = []
  const choose = (key: T, fire = true) => {
    for (const b of rows) b.setAttribute('aria-checked', String(b.dataset.key === key))
    if (fire) onSelect(key)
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
        thumb.src = src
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
    b.onclick = () => choose(key)
    rows.push(b)
    el(groupId).append(b)
  }
  choose(initial, false)
  return choose
}
