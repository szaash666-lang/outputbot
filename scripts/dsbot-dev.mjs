// Developer entry points for the merged DS-Bot workspace.
//
//   node scripts/dsbot-dev.mjs build   build the ds-bot client bundle and phone link bundle
//   node scripts/dsbot-dev.mjs test    build the plugin, then run its unit tests against this DSH
//   node scripts/dsbot-dev.mjs web     start `dsh web` on an isolated profile with ds-bot linked
//
// `web` keeps DSH data under <repo>/.dsh-dsbot-dev and never touches ~/.dsh or a user profile.
// Extra arguments after `web` are passed to the DSH CLI (for example --port 3081).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN = join(ROOT, 'packages', 'plugin', 'ds-bot')
const LINK = join(ROOT, 'dsbot', 'link')
const PNPM = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm'
// DSH embeds a commit hash in client artifacts. The merged checkout may not have a commit yet.
const DSH_TAG_COMMIT = '9c2670d3bce5275e0d1610272958121af87787bb'

function run(command, args, { cwd = ROOT, env = process.env, allowFailure = false } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (result.error) throw result.error
  if (!allowFailure && result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed (exit ${result.status ?? 'signal'})`)
  }
  return result.status ?? 1
}

function pnpmInstallArgs() {
  const args = ['install', '--no-frozen-lockfile', '--prefer-offline']
  if (process.env.DSBOT_PNPM_REGISTRY) args.push(`--config.registry=${process.env.DSBOT_PNPM_REGISTRY}`)
  return args
}

function ensureWorkspaceInstalled() {
  if (existsSync(join(ROOT, 'node_modules', '.modules.yaml'))) return
  console.log('Installing workspace dependencies (pnpm install)...')
  run(PNPM, pnpmInstallArgs())
}

function ensureLinkDeps() {
  if (existsSync(join(LINK, 'node_modules', '@noble', 'curves', 'package.json'))) return
  console.log('Installing phone-link dependencies (npm ci in dsbot/link)...')
  run(NPM, ['ci', '--include=dev', '--no-fund', '--no-audit'], { cwd: LINK })
}

function buildPlugin() {
  ensureWorkspaceInstalled()
  ensureLinkDeps()
  console.log('Building ds-bot (client.js, link.js)...')
  run(PNPM, ['run', 'build'], { cwd: PLUGIN })
}

function testPlugin() {
  buildPlugin()
  console.log('Running ds-bot unit tests against this workspace...')
  const env = { ...process.env, DSH_HARNESS: ROOT }
  run(PNPM, ['test'], { cwd: PLUGIN, env })
}

function ensureProfile(home) {
  const profile = join(home, 'profiles', 'web')
  const manifestPath = join(profile, 'package.json')
  const pluginLink = `link:${PLUGIN.replaceAll('\\', '/')}`
  let needsInstall = false
  if (!existsSync(manifestPath)) {
    mkdirSync(profile, { recursive: true })
    writeFileSync(manifestPath, `${JSON.stringify({
      name: 'dsh-profile-web',
      private: true,
      dependencies: { 'ds-bot': pluginLink },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'ds-bot'] } },
    }, null, 2)}\n`)
    needsInstall = true
  } else {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (manifest.dependencies?.['ds-bot'] !== pluginLink || !manifest.dsh?.profile?.bundles?.includes('ds-bot')) {
      manifest.dependencies = { ...(manifest.dependencies ?? {}), 'ds-bot': pluginLink }
      manifest.dsh = manifest.dsh ?? {}
      manifest.dsh.profile = manifest.dsh.profile ?? {}
      const bundles = manifest.dsh.profile.bundles ?? ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
      if (!bundles.includes('ds-bot')) bundles.push('ds-bot')
      manifest.dsh.profile.bundles = bundles
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
      needsInstall = true
    }
  }
  if (!existsSync(join(profile, 'pnpm-workspace.yaml'))) {
    writeFileSync(join(profile, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
    needsInstall = true
  }
  if (needsInstall || !existsSync(join(profile, 'node_modules', 'ds-bot'))) {
    console.log(`Installing the linked ds-bot plugin into ${profile}...`)
    const env = { ...process.env, DSH_HOME: home }
    run(PNPM, pnpmInstallArgs(), { cwd: profile, env })
  }
  return profile
}

function startWeb(args) {
  ensureWorkspaceInstalled()
  const webDist = join(ROOT, 'apps', 'web', 'dist', 'index.html')
  if (!existsSync(webDist)) {
    console.log('DSH web artifacts are missing; running pnpm run build first...')
    run(PNPM, ['run', 'build'], {
      env: { ...process.env, DSH_CLIENT_COMMIT_HASH: process.env.DSH_CLIENT_COMMIT_HASH ?? DSH_TAG_COMMIT },
    })
  }
  const home = process.env.DSBOT_DEV_DSH_HOME
    ? resolve(process.env.DSBOT_DEV_DSH_HOME)
    : join(ROOT, '.dsh-dsbot-dev')
  mkdirSync(home, { recursive: true })
  ensureProfile(home)
  const env = { ...process.env, DSH_HOME: home }
  console.log(`Starting dsh web with DSH_HOME=${home}`)
  console.log('The ds-bot plugin is linked to packages/plugin/ds-bot. Configure a model in Settings or set DEEPSEEK_API_KEY.')
  run(PNPM, ['dsh', '--profile', 'web', '--no-open', ...args], { env })
}

const [command, ...rest] = process.argv.slice(2)
try {
  if (command === 'build') buildPlugin()
  else if (command === 'test') testPlugin()
  else if (command === 'web') startWeb(rest)
  else {
    console.error('usage: node scripts/dsbot-dev.mjs <build|test|web> [-- dsh args]')
    process.exit(1)
  }
} catch (error) {
  console.error(String(error?.message ?? error))
  process.exit(1)
}
