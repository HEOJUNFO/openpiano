export const el = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T

export const button = (id: string): HTMLButtonElement => el<HTMLButtonElement>(id)
export const input = (id: string): HTMLInputElement => el<HTMLInputElement>(id)
export const select = (id: string): HTMLSelectElement => el<HTMLSelectElement>(id)
export const dialog = (id: string): HTMLDialogElement => el<HTMLDialogElement>(id)

export const labelTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
