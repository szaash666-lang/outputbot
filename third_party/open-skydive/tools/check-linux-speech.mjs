// Offline DEB acceptance with synthetic input. Run under Xvfb, see docs/testing.md#replaying-mandarin-on-linux.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import sherpa from 'sherpa-onnx-node'
import { Speech } from '../desktop/speech.mjs'
import { modelName } from '../desktop/speech-packs.mjs'
import { openPractice } from './launch-practice.mjs'

assert.equal(process.platform, 'linux')
assert.ok(process.env.DISPLAY, 'Run under xvfb-run -a')
const root = process.env.SKYDIVE_TEST_KOKORO
assert.ok(root, 'Set SKYDIVE_TEST_KOKORO to the extracted Kokoro v1.1-zh directory')
const tts = new sherpa.OfflineTts({
  model: {
    kokoro: {
      model: join(root, 'model.int8.onnx'),
      voices: join(root, 'voices.bin'),
      tokens: join(root, 'tokens.txt'),
      lexicon: join(root, 'lexicon-zh.txt'),
    },
    numThreads: 2,
    provider: 'cpu',
  },
})
const finals = []
const speech = new Speech(join('/opt/open-skydive/resources/voice', modelName), (text, final) => {
  if (final) finals.push(text)
})

function fixture(dir, phrase, speed) {
  const raw = join(dir, 'raw.wav')
  const wav = join(dir, 'input.wav')
  if (speed) sherpa.writeWave(raw, tts.generate({ text: phrase, sid: 3, speed }))
  else execFileSync('espeak-ng', ['-v', 'en-us', '-s', '145', '-w', raw, phrase])
  execFileSync('sox', ['-D', raw, '-r', '16000', '-c', '1', '-b', '16', wav, 'pad', '1', '4'])
  const { samples, sampleRate } = sherpa.readWave(wav)
  assert.equal(sampleRate, 16000)
  speech.reset()
  finals.length = 0
  for (let i = 0; i < samples.length; i += 320) speech.push(samples.subarray(i, i + 320))
  console.log('Direct recognition', phrase, speed, finals)
  const normalize = (s) => s.toLowerCase().replace(/[\s，,。.!！]/g, '')
  assert.deepEqual(finals.map(normalize), [normalize(phrase)])
  return { wav, duration: Math.ceil(samples.length / 16) }
}

async function trial(dir, phrase, expected, speed) {
  const { wav, duration } = fixture(dir, phrase, speed)
  const app = await _electron.launch({
    executablePath: '/usr/bin/open-skydive',
    chromiumSandbox: true,
    args: [
      '--disable-gpu',
      '--user-data-dir=' + join(dir, 'profile'),
      '--use-fake-device-for-media-stream',
      '--use-file-for-fake-audio-capture=' + wav + '%noloop',
    ],
  })
  try {
    const page = await app.firstWindow()
    await openPractice(page)
    await page.bringToFront()
    await page.evaluate(() => {
      const poster = document.querySelector('.poster')
      const sample = window.sample = { initial: poster.dataset.theme, themes: [], stops: 0, errors: 0 }
      new MutationObserver((records) => {
        for (const [i] of records.entries()) sample.themes.push(records[i + 1]?.oldValue ?? poster.dataset.theme)
      }).observe(poster, { attributeOldValue: true, attributeFilter: ['data-theme'] })
      window.sky.listen((op, data) => {
        if (op === 'transcript' && data.text) sample.partial = data.text
        if (op === 'error') sample.errors++
        if (op !== 'state') return
        if (data.phase === 'idle' && data.text === '已停止') sample.stops++
        if (data.phase === 'error') sample.errors++
        sample.phase = data.phase
      })
    })
    await page.locator('#mic').click()
    // Keep observing past the endpoint for late or transient changes. Closing
    // the mic before reading state could itself stop a task.
    await page.waitForTimeout(duration + 2200)
    const sample = await page.evaluate(() => ({ ...window.sample, final: document.querySelector('.poster').dataset.theme }))
    console.log('Practice Canvas', expected, sample)
    assert.equal(sample.initial, 'sea')
    assert.equal(sample.errors, 0)
    assert.equal(sample.phase, expected === 'stop' ? 'idle' : 'done')
    assert.equal(sample.stops, expected === 'stop' ? 1 : 0)
    assert.deepEqual(sample.themes, expected === 'stop' ? [] : [expected])
    assert.equal(sample.final, expected === 'stop' ? 'sea' : expected)
  } finally {
    await app.close()
  }
}

const cases = [
  ['Change the color to Sunset', 'dusk'],
  ['把配色改成日落', 'dusk', 1],
  ['把配色改成日落，算了取消', 'stop', 1],
  ['把配色改成日落算了取消', 'stop', 1],
  ['把配色改成日落，算了取消', 'stop', 1.2],
  ['把配色改成日落，别改了', 'stop', 1],
  ['把配色改成日落，不对，改成森林', 'forest', 1],
]
for (const args of cases) {
  const dir = mkdtempSync(join(tmpdir(), 'skydive-speech-'))
  try {
    await trial(dir, ...args)
  } catch (error) {
    console.error(args, error.message)
    process.exitCode = 1
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
