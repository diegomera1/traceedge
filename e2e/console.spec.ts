import { readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { corpus } from '../shared/corpus.ts'

const b = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const modal = (p: Page) => p.getByRole('dialog')
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const dialog of await page.getByRole('dialog').all())
    expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
}
async function scan(page: Page) {
  const report = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(
    report.violations.map((v) => [v.id, v.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary])]),
  ).toEqual([])
}
test('an operator previews mixed inputs, filters outcomes and sends the identical bytes to both engines', async ({
  page: p,
}) => {
  await p.goto('/')
  await expect(p.getByRole('heading', { name: 'Stored readings' })).toBeVisible()
  await scan(p)
  await p.keyboard.press('Tab')
  await expect(p.getByText('Skip to workspace')).toBeFocused()
  await b(p, 'Send batch').focus()
  await p.keyboard.press('Enter')
  await expect(b(p, 'Close panel')).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(b(p, 'Send batch')).toBeFocused()
  await b(p, 'Send batch').click()
  await p.getByLabel('Dataset seed').fill('8231')
  await p.getByRole('combobox', { name: 'Records', exact: true }).selectOption('32')
  await b(p, 'Dry run').click()
  await expect(p.getByText(/Nothing stored/)).toBeVisible()
  const region = p.getByRole('region', { name: 'Results by row' })
  await p.getByLabel('Filter outcomes').focus()
  await p.keyboard.press('Tab')
  await expect(region).toBeFocused()
  await p.keyboard.press('End')
  await expect.poll(() => region.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await p.getByLabel('Filter outcomes').selectOption('rejected')
  await expect(modal(p).locator('tbody tr').first()).toContainText('rejected')
  await scan(p)
  await b(p, 'Submit batch').click()
  await expect(modal(p).getByRole('heading', { name: /Batch receipt/ })).toBeVisible()
  await expect(modal(p).locator('.mono').first()).toContainText('Rust / WASM')
  const counts = modal(p).locator('dd')
  const stored = Number(await counts.nth(0).textContent())
  expect(stored).toBeGreaterThan(0)
  expect(await p.getByLabel('Validator').inputValue()).toBe('typescript')
  const ready = p.waitForEvent('download')
  await modal(p).getByRole('link', { name: /bytes/ }).click()
  const download = await ready
  expect(
    readFileSync(await download.path()).equals(Buffer.from(corpus(8231, 32, 32, true)[0] ?? [])),
  ).toBe(true)
  await download.delete()
  await b(p, 'Replay batch').click()
  await expect(modal(p).locator('.mono').first()).toContainText('TypeScript')
  await expect(counts.nth(1)).toHaveText(String(stored))
  await expect(counts.nth(0)).toHaveText('0')
  await scan(p)
})
test('a manual conflict preserves the original reading and the auditor cannot replay', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 375, height: 840 })
  await p.goto('/')
  await expect(p.getByRole('heading', { name: 'Stored readings' })).toBeVisible()
  await fits(p)
  async function single(value: string, expected: string) {
    await b(p, 'Send batch').click()
    await b(p, 'Single reading').click()
    await p.getByLabel('Sensor ID', { exact: true }).fill('918005')
    await p.getByLabel('Sequence').fill('805')
    await p.getByLabel(/Reading \(/).fill(value)
    await fits(p)
    await b(p, 'Submit batch').click()
    await expect(modal(p).locator('tbody tr')).toContainText(expected)
    await fits(p)
    await b(p, 'Close panel').click()
  }
  await single('9500', 'accepted')
  await single('4800', 'conflict')
  await p.getByLabel('Search by sensor ID').fill('918005')
  await p.getByLabel('Filter by metric').selectOption('temperature')
  await p.getByLabel('Filter by condition').selectOption('above')
  await expect(p.locator('button.grid-row')).toHaveCount(1)
  await expect(p.locator('button.grid-row')).toContainText('9.5 °C')
  await p.locator('button.grid-row').click()
  await expect(modal(p)).toContainText('9500')
  await b(p, 'Close panel').click()
  await p.getByLabel('Demo role').selectOption('auditor')
  await expect(p.getByText('Read only')).toBeVisible()
  await expect(b(p, 'Send batch')).toHaveCount(0)
  await b(p, 'Receipts').click()
  await fits(p)
  await p.locator('button.receipt-row').first().click()
  await expect(modal(p).locator('.verdicts')).toBeVisible()
  await expect(b(p, 'Replay batch')).toHaveCount(0)
  await b(p, 'Close panel').click()
  await p.getByLabel('Plant').selectOption('south')
  await expect(p.getByLabel('Plant')).toHaveValue('south')
  await fits(p)
  await scan(p)
})
test('benchmark controls select actual p50 and p95 samples, including the original run', async ({
  page: p,
}) => {
  await p.goto('/')
  await b(p, 'Benchmark').click()
  await expect(p.getByRole('heading', { name: 'Benchmark lab' })).toBeVisible()
  await expect(p.getByText(/7.049/)).toBeVisible()
  await b(p, '95th percentile').click()
  await expect(p.getByText(/8.901/)).toBeVisible()
  await p.getByLabel('Benchmark data').selectOption('clean')
  await p.getByLabel('Timing series').selectOption('row')
  await expect(p.getByText(/97.47/)).toBeVisible()
  await scan(p)
  const ready = p.waitForEvent('download')
  await p.getByRole('link', { name: 'Download selected run' }).click()
  const download = await ready
  expect(JSON.parse(readFileSync(await download.path(), 'utf8')).http.pairs).toBe(288)
  await download.delete()
  await p.setViewportSize({ width: 320, height: 735 })
  await fits(p)
  await b(p, 'Readings').click()
  await fits(p)
})
