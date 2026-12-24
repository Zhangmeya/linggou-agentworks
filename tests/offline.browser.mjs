process.env.AW_TEST_OFFLINE = '1'
await import('./offline-install.mjs')
await import('./trial.browser.mjs')
await import('./readiness.mjs')
