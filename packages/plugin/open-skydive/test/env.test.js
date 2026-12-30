import assert from 'node:assert/strict'
import { test } from 'node:test'
import { envHasSecrets, scrubEnv, sidecarEnv } from '../src/host/env.js'

test('scrubEnv drops host API keys and DSH variables', () => {
  const env = scrubEnv({
    PATH: '/usr/bin',
    OPENAI_API_KEY: 'sk-test',
    DEEPSEEK_API_KEY: 'ds-test',
    DSH_HOME: '/tmp/dsh',
    DS_BOT_RUNTIME_DIR: '/tmp/bot',
    SKYDIVE_OCR_LANG: 'eng',
  })
  assert.equal(env.PATH, '/usr/bin')
  assert.equal(env.SKYDIVE_OCR_LANG, 'eng')
  assert.equal(env.OPENAI_API_KEY, undefined)
  assert.equal(env.DEEPSEEK_API_KEY, undefined)
  assert.equal(env.DSH_HOME, undefined)
  assert.equal(envHasSecrets(env), false)
})

test('sidecarEnv sets the bridge and never copies secrets', () => {
  const env = sidecarEnv({
    source: { PATH: '/bin', OPENAI_API_KEY: 'sk-test', VALEN_API_KEY: 'valen' },
    port: 8766,
    token: 'abc',
    ocrLang: 'eng+chi_sim',
  })
  assert.equal(env.SKYDIVE_MCP_PORT, '8766')
  assert.equal(env.SKYDIVE_MCP_TOKEN, 'abc')
  assert.equal(env.SKYDIVE_MCP_BRIDGE_ONLY, '1')
  assert.equal(env.SKYDIVE_OCR_LANG, 'eng+chi_sim')
  assert.equal(env.OPENAI_API_KEY, undefined)
  assert.equal(env.VALEN_API_KEY, undefined)
  assert.equal(envHasSecrets(env), false)
})
