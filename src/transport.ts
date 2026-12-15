import type { Score } from './score'
export const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T
export const button = (id: string) => el<HTMLButtonElement>(id)
export const input = (id: string) => el<HTMLInputElement>(id)
export const dialog = (id: string) => el<HTMLDialogElement>(id)

export const labelTime = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

/** Show the play position on the thin line of the timeline. */
export function transport() {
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

/** Open and close a panel from its button. A click or a focus outside the pair closes the panel. */
export function popover(id: string, popup: string) {
  const toggle = button(id)
  const panel = el(popup)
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

/** Fill a group with one radio button for each item. The result selects an item from code. */
export function choices<T extends string>(
  group: string,
  items: Record<T, string>,
  initial: T,
  select: (key: T) => void,
  preview?: (key: T) => string,
) {
  const rows: HTMLButtonElement[] = []
  const choose = (key: T, fire = true) => {
    for (const b of rows) b.setAttribute('aria-checked', String(b.dataset.key === key))
    if (fire) select(key)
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
    el(group).append(b)
  }
  choose(initial, false)
  return choose
}
