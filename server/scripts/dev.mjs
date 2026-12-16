import { spawn } from 'node:child_process'

const tsc = ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json']
const children = []
let stopping = false

function run(command, args) {
  const child = spawn(command, args, { stdio: 'inherit', env: process.env })
  children.push(child)
  return child
}

function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) child.kill('SIGTERM')
  process.exitCode = code
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

const initial = run(process.execPath, tsc)
initial.on('exit', (code) => {
  if (code !== 0) return stop(code ?? 1)
  run(process.execPath, [...tsc, '--watch', '--preserveWatchOutput'])
  const server = run(process.execPath, ['--watch', 'dist/src/index.js'])
  server.on('exit', (serverCode) => {
    if (!stopping && serverCode !== 0) stop(serverCode ?? 1)
  })
})
