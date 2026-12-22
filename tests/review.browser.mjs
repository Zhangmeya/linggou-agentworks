import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { reviewDir } from '../scripts/release-utils.mjs'
const browser = await chromium.launch({ headless: true, executablePath: process.env.AW_BROWSER || undefined })
try {
  const page = await browser.newPage({ locale: 'zh-CN', offline: true, viewport: { width: 1536, height: 960 } })
  const errors = []
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('requestfailed', (req) => errors.push(req.failure()?.errorText))
  page.on('request', (req) => {
    if (!req.url().startsWith('file:')) errors.push('出现外部请求')
  })
  const url = pathToFileURL(join(reviewDir, '逐页对照.html')).href
  await page.goto(url)
  const el = (id) => page.locator('#' + id)
  const click = (mode) => page.locator('[data-mode="' + mode + '"]').click()
  const img = el('media').locator('img')
  const verify = async (n) => {
    await expect(img).toHaveCount(n)
    await img.evaluateAll(async (images) => {
      await Promise.all(
        images.map(async (image) => {
          await image.decode()
          if (
            Number(image.getAttribute('width')) !== image.naturalWidth ||
            Number(image.getAttribute('height')) !== image.naturalHeight
          )
            throw Error('图片尺寸不符 ' + image.alt)
        }),
      )
    })
  }
  const viewport = async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    const overflow = await page.evaluate(() =>
      ['html', 'body', 'main', 'article', '.toolbar', '.media', '.range'].filter((s) => {
        const e = document.querySelector(s)
        return e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1
      }),
    )
    assert.deepEqual(overflow, [], '页面超出窗口 ' + width + 'px ' + overflow.join(','))
  }
  const links = el('nav').locator('a')
  await expect(links).toHaveCount(50)
  await expect(el('prev')).toBeDisabled()
  const checked = new Set()
  for (let i = 0; i < 50; i++) {
    const link = links.nth(i)
    const hash = await link.getAttribute('href')
    await link.click()
    await expect(link).toHaveAttribute('aria-current', 'page')
    await expect(el('choose')).toHaveValue(hash.substring(1))
    await expect(el('title')).toContainText(hash.substring(1))
    const n = i < 22 ? 8 : i < 34 ? 2 : 1
    await expect(el('size').locator('option')).toHaveCount(n)
    for (let j = 0; j < n; j++) {
      if (n > 1) await el('size').selectOption(String(j))
      await verify(i < 22 ? 2 : 1)
      const urls = await img.evaluateAll((list) => list.map((a) => a.getAttribute('src')))
      if (i < 22) assert.equal(urls[0], 'screens/pixso/' + hash.slice(1) + '.png')
      urls.forEach((u) => checked.add(u))
    }
  }
  assert.equal(checked.size, 238)
  await expect(el('next')).toBeDisabled()
  await page.goto(url + '#03')
  await expect(el('title')).toContainText('AI 对话')
  await click('blend')
  await verify(2)
  await expect(el('range')).toBeVisible()
  const box = await el('media').locator('.shot').boundingBox()
  await page.mouse.move(box.x + box.width * 0.5, box.y + 40)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.23, box.y + 40, { steps: 5 })
  await page.mouse.up()
  await expect(el('split')).toHaveValue('23')
  assert.equal(page.context().pages().length, 1)
  await el('split').fill('68')
  await expect(el('media')).toHaveAttribute('style', /--split:\s*68%/)
  await el('split').press('ArrowRight')
  await expect(el('split')).toHaveValue('69')
  await expect(el('title')).toContainText('AI 对话')
  await el('size').selectOption('5')
  await verify(1)
  await expect(img).toHaveAttribute('width', '390')
  await click('reference')
  await expect(el('size')).toBeHidden()
  await expect(img).toHaveAttribute('src', 'screens/pixso/03.png')
  await click('pair')
  await verify(2)
  await page.keyboard.press('ArrowRight')
  await expect(el('title')).toContainText('04')
  await page.keyboard.press('ArrowLeft')
  await expect(el('title')).toContainText('03')
  await click('web')
  await verify(1)
  const popup = page.waitForEvent('popup')
  await el('media').locator('.shot').click()
  const full = await popup
  await full.waitForLoadState()
  assert.equal(full.url(), await img.evaluate((e) => e.src))
  await full.close()
  for (const width of [1366, 1024, 821, 768, 390, 360, 320]) {
    await viewport(width, 820)
    if (width <= 820) {
      await el('choose').selectOption('10')
      await expect(el('title')).toContainText('自建检查点')
      await click('blend')
      await verify(2)
      await viewport(width, 740)
      await click('pair')
      await el('choose').selectOption('T16')
      await expect(el('title')).toContainText('账号操作记录')
      await verify(1)
      await viewport(width, 740)
      await el('choose').selectOption('02')
      await expect(el('title')).toContainText('交付趋势')
    }
  }
  assert.deepEqual(errors, [])
  console.log('离线对照页已核验 · 50 个状态，' + checked.size + ' 张图，分屏拖动、键盘、切换尺寸和原图打开均通过')
} finally {
  await browser.close()
}
