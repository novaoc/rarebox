export class BattleLabError extends Error {
  constructor(message, code = 'BATTLE_LAB_ERROR') {
    super(message)
    this.name = 'BattleLabError'
    this.code = code
  }
}

export class IllegalActionError extends BattleLabError {
  constructor(message) {
    super(message, 'ILLEGAL_ACTION')
    this.name = 'IllegalActionError'
  }
}

export class AbortRunError extends BattleLabError {
  constructor(message = 'Battle Lab run cancelled.') {
    super(message, 'ABORTED')
    this.name = 'AbortError'
  }
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw new AbortRunError()
}
