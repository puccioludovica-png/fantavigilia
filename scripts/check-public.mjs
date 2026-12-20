import puppeteer from 'puppeteer-core'

const address = 'https://puccioludovica-png.github.io/fantavigilia/'
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const response = await page.goto(address, { waitUntil: 'networkidle0' })
  console.log(JSON.stringify({ status: response.status(), url: page.url(), title: await page.title(), text: (await page.evaluate(() => document.body.textContent)).slice(0, 400), errors }))
  await page.waitForSelector('#invite-code', { timeout: 20000 })
  const details = await page.evaluate(() => ({
    title: document.title,
    hasConfigurationError: document.body.textContent?.includes('Configurazione Supabase mancante'),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }))
  if (response.status() !== 200 || details.hasConfigurationError || details.overflow || errors.length) {
    throw new Error(JSON.stringify({ status: response.status(), details, errors }))
  }
  console.log(`OK: sito pubblico HTTPS, accesso con codice disponibile, layout mobile. ${address}`)
} finally { await browser.close() }
