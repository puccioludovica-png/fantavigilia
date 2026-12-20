import { mkdir, readFile } from 'node:fs/promises'
import puppeteer from 'puppeteer-core'

const code = (await readFile('local-secrets/inviti-visualwheel.csv', 'utf8')).trim().split(/\r?\n/)[1]?.split(',')[2]
if (!code) throw new Error('Codice visuale mancante')
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] })
await mkdir('docs/screenshots', { recursive: true })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle0' })
  await page.type('#invite-code', code)
  await page.type('#nickname', 'TestVisualWheel')
  await page.type('#holiday', 'Carnevale')
  await (await page.$('#photo')).uploadFile('src/assets/hero.png')
  await page.click('.join-form button[type=submit]')
  await page.waitForSelector('.wheel-launch', { timeout: 30000 })
  await page.click('.wheel-launch')
  await page.waitForSelector('.wheel-page')
  for (const width of [320, 390, 430]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 1 })
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      tinyButtons: [...document.querySelectorAll('button')].filter((button) => {
        const box = button.getBoundingClientRect()
        return box.width > 0 && box.height > 0 && (box.width < 44 || box.height < 44)
      }).map((button) => button.textContent?.trim().slice(0, 30)),
    }))
    if (metrics.overflow || metrics.tinyButtons.length) throw new Error(`Ruota ${width}px: ${JSON.stringify(metrics)}`)
    await page.screenshot({ path: `docs/screenshots/wheel-${width}.png`, fullPage: true })
  }
  if (errors.length) throw new Error(`Errori pagina: ${errors.join('; ')}`)
  console.log('OK: schermata Ruota 320/390/430 px, nessun overflow o pulsante piccolo.')
} finally { await browser.close() }
