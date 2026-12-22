import { start } from './launch.mjs'
try {
  start(true)
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
