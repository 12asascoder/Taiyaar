// Runs hostile code. Backends: Docker (production), macOS sandbox-exec (development). Fails closed otherwise.
// The child never inherits our environment, so it cannot read secrets from it.
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, rm, chmod } from 'node:fs/promises'
import { existsSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

export const LIMITS = { cpuSeconds: 2, memoryMb: 256, outputBytes: 64 * 1024 }
export const LANGS = {
  python: { file: 'main.py', image: 'python:3.14-slim', run: d => ['python3', '-I', '-B', `${d}/main.py`] },
  javascript: { file: 'main.js', image: 'node:24-slim', run: d => ['node', '--max-old-space-size=256', `${d}/main.js`] },
  java: { file: 'Main.java', image: 'eclipse-temurin:21', compile: d => ['javac', '-J-Xmx256m', '-d', d, `${d}/Main.java`],
    run: d => ['java', '-Xmx200m', '-Xss8m', '-XX:+UseSerialGC', '-cp', d, 'Main'] },
  cpp: { file: 'main.cpp', image: 'gcc:14', compile: d => ['g++', '-O1', '-std=c++17', '-o', `${d}/a.out`, `${d}/main.cpp`], run: d => [`${d}/a.out`] },
}

export class Unavailable extends Error {}

const which = cmd => { try { return execFileSync('/bin/sh', ['-c', `command -v ${cmd}`]).toString().trim() } catch { return null } }
export function backend() {
  if (process.env.SANDBOX === 'off') return null
  if (which('docker')) { try { execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 5000 }); return 'docker' } catch { /* no daemon */ } }
  return process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec') && process.env.NODE_ENV !== 'production' ? 'sandbox-exec' : null
}

function exec(argv, { input = '', wallMs, cwd, onKill }) {
  return new Promise(resolve => {
    const child = spawn(argv[0], argv.slice(1), { cwd, detached: true, env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: cwd, TMPDIR: cwd } })
    const out = [], err = []
    let size = 0, reason = null
    const kill = why => { reason ??= why; try { process.kill(-child.pid, 'SIGKILL') } catch { /* gone */ } onKill?.() }
    const timer = setTimeout(() => kill('time'), wallMs)
    const take = buf => chunk => { size += chunk.length; if (size > LIMITS.outputBytes) return kill('output'); buf.push(chunk) }
    child.stdout.on('data', take(out))
    child.stderr.on('data', take(err))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    child.on('error', () => { clearTimeout(timer); resolve({ code: 127, stdout: '', stderr: 'could not start', reason: 'runtime' }) })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString().slice(0, 2000),
        reason: reason ?? (signal === 'SIGXCPU' || code === 152 || code === 137 ? 'time or memory' : code ? 'runtime' : null) })
    })
  })
}

// The compiler needs to start helper processes; the candidate's program does not, so a fork bomb cannot start.
// Language runtimes installed under a home folder (CI tool caches, conda) still need to read their own files.
const runtimeRead = bin => { const root = path.dirname(path.dirname(bin)); return root !== os.homedir() && root.split('/').length > 3 ? `(subpath "${root}")` : '' }

const profile = (dir, compiling, bin) => `(version 1)(allow default)(deny network*)${compiling ? '' : '(deny process-fork)'}
(deny file-write*)(allow file-write* (subpath "${dir}") (literal "/dev/null"))
(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/etc") (subpath "/private/tmp"))
(allow file-read-data (subpath "${dir}") ${runtimeRead(bin)})`

function command(kind, lang, argv, dir, writable) {
  if (kind === 'sandbox-exec') {
    const tool = argv[0].startsWith('/') ? argv[0] : which(argv[0])
    // javac and java start helper processes on some JDK shims, so resolve the real binary
    const real = lang === 'java' ? `${execFileSync('/usr/libexec/java_home').toString().trim()}/bin/${argv[0]}` : realpathSync(tool)
    const sh = `ulimit -t ${writable ? 20 : LIMITS.cpuSeconds + (lang === 'java' ? 1 : 0)}; ulimit -f 20480; exec "$@"`
    return { argv: ['/usr/bin/sandbox-exec', '-p', profile(dir, writable, real), '/bin/sh', '-c', sh, 'sh', real, ...argv.slice(1)] }
  }
  const name = 'run-' + crypto.randomBytes(8).toString('hex')
  const cpu = writable ? 20 : LIMITS.cpuSeconds + (lang === 'java' ? 1 : 0)
  return {
    argv: ['docker', 'run', '--rm', '-i', '--name', name, '--network', 'none', '--read-only', '--user', '65534:65534',
      '--memory', writable ? '512m' : `${LIMITS.memoryMb}m`, '--memory-swap', writable ? '512m' : `${LIMITS.memoryMb}m`,
      '--cpus', '1', '--pids-limit', '64', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      '--ulimit', `cpu=${cpu}`, '--tmpfs', '/tmp:rw,size=32m', '-v', `${dir}:/box:${writable ? 'rw' : 'ro'}`, LANGS[lang].image, ...argv],
    onKill: () => spawn('docker', ['kill', name], { stdio: 'ignore' }).on('error', () => {}),
  }
}

// ponytail: at most 4 sandboxes at once, others wait; use a job queue and more hosts if runs back up
let active = 0
const waiting = []
async function slot(fn) {
  while (active >= 4) await new Promise(r => waiting.push(r))
  active++
  try { return await fn() } finally { active--; waiting.shift()?.() }
}

/** Compiles once, then runs once per input. Returns {compileError} or {runs: [{stdout, reason}]}. */
export async function runCode(lang, source, inputs, kind = backend()) {
  if (!kind) throw new Unavailable('No code sandbox is available on this server.')
  if (!LANGS[lang]) throw new Error('unknown language')
  return slot(async () => {
    const dir = realpathSync(await mkdtemp(path.join(os.tmpdir(), 'box-')))
    const inside = kind === 'docker' ? '/box' : dir
    try {
      await writeFile(path.join(dir, LANGS[lang].file), source)
      await chmod(dir, kind === 'docker' ? 0o777 : 0o700)
      if (LANGS[lang].compile) {
        const c = command(kind, lang, LANGS[lang].compile(inside), dir, true)
        const r = await exec(c.argv, { wallMs: 30_000, cwd: dir, onKill: c.onKill })
        if (r.reason) return { compileError: r.stderr.replaceAll(dir, '.') || 'compilation failed' }
      }
      const runs = []
      for (const input of inputs) {
        const c = command(kind, lang, LANGS[lang].run(inside), dir, false)
        // wall clock allows for runtime start-up; the CPU limit is what bounds the candidate's code
        // starting a container can take seconds on a busy host; the CPU limit is what stops the candidate's code
        const wallMs = (kind === 'docker' ? 10_000 : 1000) + LIMITS.cpuSeconds * 1000 + (lang === 'java' ? 2000 : 0)
        const r = await exec(c.argv, { input, wallMs, cwd: dir, onKill: c.onKill })
        runs.push({ stdout: r.stdout, stderr: r.stderr.replaceAll(dir, '.'), reason: r.reason })
        if (r.reason === 'time' && runs.filter(x => x.reason === 'time').length >= 2) break // do not burn the whole set
      }
      return { runs }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}
