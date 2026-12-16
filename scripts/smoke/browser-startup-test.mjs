import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('browser-smoke.mjs', import.meta.url))
const fixtureDir = mkdtempSync(join(tmpdir(), 'rarebox-smoke-startup-'))

function expectStartupFailure(executable, expected) {
  const { status, error, stdout, stderr } = spawnSync(process.execPath, [script], {
    env: { ...process.env, CI: 'true', PUPPETEER_EXECUTABLE_PATH: executable },
    encoding: 'utf8',
    timeout: 15_000,
  })
  if (error) throw error
  assert.equal(status, 1, stdout + stderr)
  assert.match(stderr, expected)
  assert.doesNotMatch(stdout, /Browser smoke tests passed|^\[preview\]/m)
}

try {
  expectStartupFailure(join(fixtureDir, 'no-browser-here'), /PUPPETEER_EXECUTABLE_PATH is not executable/)
  // Node is executable but is not Chrome. No browser or Vite server is needed.
  expectStartupFailure(process.execPath, /Browser smoke did not run: could not launch/)
  console.log('PASS browser smoke fails on missing and unusable Chrome in CI')
} finally {
  rmSync(fixtureDir, { recursive: true, force: true })
}
