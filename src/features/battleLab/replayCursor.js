export function createReplayCursor(replay) {
  const last = Math.max(0, (replay?.steps?.length || 1) - 1)
  return {
    index: 0,
    last,
    playing: false,
  }
}

export function clampStep(cursor, nextIndex) {
  const last = cursor?.last ?? 0
  const index = Math.max(0, Math.min(last, Number(nextIndex) || 0))
  return { ...cursor, index }
}

export function firstStep(cursor) {
  return clampStep(cursor, 0)
}

export function lastStep(cursor) {
  return clampStep(cursor, cursor.last)
}

export function nextStep(cursor) {
  return clampStep(cursor, cursor.index + 1)
}

export function prevStep(cursor) {
  return clampStep(cursor, cursor.index - 1)
}

export function jumpToStep(cursor, index) {
  return clampStep(cursor, index)
}

export function setPlaying(cursor, playing) {
  return { ...cursor, playing: Boolean(playing) }
}
