/** One color per trip day, repeating after eight days. Chosen to stand out on a light map. */
const DAY_COLORS = ['#e0662f', '#2f7fd6', '#2a9d6f', '#b5459b', '#c99412', '#6b5bd2', '#c0392b', '#178a9c']

export const IDEAS_COLOR = '#7a8380'

export function dayColor(index: number): string {
  return DAY_COLORS[index % DAY_COLORS.length]
}
