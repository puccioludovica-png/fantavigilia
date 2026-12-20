import { mkdir, readFile } from 'node:fs/promises'
import puppeteer from 'puppeteer-core'

const code = (await readFile('local-secrets/inviti-browser2.csv', 'utf8')).trim().split(/\r?\n/)[1]?.split(',')[2]
if (!code) throw new Error('Manca il codice di prova del browser')
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] })
await mkdir('docs/screenshots', { recursive: true })
try {
  const page = await browser.newPage()
  const failures = []
  page.on('pageerror', (error) => failures.push(error.message))
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle0' })
  await page.waitForSelector('#invite-code')
  await page.type('#invite-code', code)
  await page.type('#nickname', 'TestBrowser2')
  await page.type('#holiday', 'Carnevale')
  const photo = await page.$('#photo')
  await photo.uploadFile('src/assets/hero.png')
  await page.click('.join-form button[type=submit]')
  await page.waitForFunction(() => Boolean(document.querySelector('.score-card')), { timeout: 30000 })
  await page.waitForFunction(() => {
    const image = document.querySelector('.score-card .avatar-photo')
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
  }, { timeout: 20000 })
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.score-card')
  for (const width of [320, 390, 430]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 1 })
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      tinyButtons: [...document.querySelectorAll('button')].filter((button) => {
        const box = button.getBoundingClientRect()
        return box.width > 0 && box.height > 0 && (box.width < 44 || box.height < 44)
      }).map((button) => button.textContent?.trim().slice(0, 30)),
    }))
    if (metrics.overflow || metrics.tinyButtons.length) throw new Error(`Layout ${width}px: ${JSON.stringify(metrics)}`)
    await page.screenshot({ path: `docs/screenshots/live-${width}.png`, fullPage: true })
  }
  if (failures.length) throw new Error(`Errori browser: ${failures.join('; ')}`)
  console.log('OK: ingresso browser, foto privata, sessione persistente, layout 320/390/430 px.')
} finally { await browser.close() }
