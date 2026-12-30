// Lazy DSH entry: Cordis can read name/inject without loading the sidecar runtime.
export const name = 'open-skydive'
export const inject = ['dsBotPlugins']

export async function apply(ctx, config = {}) {
  const host = await import('./src/host/index.js')
  return host.apply(ctx, config)
}
