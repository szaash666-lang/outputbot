import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

// Instantiate the actual handler table without launching Electron or opening a device.
const main = readFileSync(new URL('../../desktop/main.mjs', import.meta.url), 'utf8')
const controls = main.slice(main.indexOf('function windowControls()'), main.indexOf('function register()'))

export function controlHandlers(host = {}) {
  return runInNewContext(controls + '\ncreateControlHandlers()', {
    createMacPermissionRequest: () => undefined,
    systemPreferences: {}, dialog: {}, win: {}, macBundle: {}, process,
    ...host,
  })
}
