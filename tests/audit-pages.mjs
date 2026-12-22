import { spawnSync } from 'node:child_process'
process.env.AW_A11Y = 'yes'
process.env.AW_SIZES = '1500x920,360x780'
let failed = 0
for (const task of ['screens', 'operations', 'trial']) {
  const child = spawnSync(process.execPath, ['tests/' + task + '.browser.mjs'], {
    stdio: 'inherit',
    windowsHide: true,
  })
  if (child.status !== 0) failed++
}
process.exitCode = failed ? 1 : 0
