import settings from './data/views.json'

export type Angle = keyof typeof settings
export type CameraSpec = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  number,
  number,
]
export const views: Record<Angle, CameraSpec> = settings as unknown as Record<Angle, CameraSpec>
export const shots = Object.keys(views) as Angle[]
