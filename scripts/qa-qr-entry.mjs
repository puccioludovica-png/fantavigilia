import puppeteer from 'puppeteer-core'

const code = 'FVABCDEFGHJKLM'
const address = process.argv[2] ?? 'http://127.0.0.1:5173/'
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(new URL(`#code=${code}&division=adulti`, address).href, { waitUntil: 'networkidle0' })
  await page.waitForSelector('#invite-code')
  const initial = await page.evaluate(() => ({
    code: document.querySelector('#invite-code')?.value,
    title: document.querySelector('.join-form h2')?.textContent,
  }))
  if (initial.code !== code || initial.title !== 'Accedi alla partita') throw new Error('Il QR adulto non apre il login con codice compilato.')
  for (const width of [320, 390, 430]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 1 })
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      smallButtons: [...document.querySelectorAll('button')].filter((button) => {
        const box = button.getBoundingClientRect()
        return box.width > 0 && box.height > 0 && (box.width < 44 || box.height < 44)
      }).map((button) => button.textContent?.trim()),
    }))
    if (layout.overflow || layout.smallButtons.length) throw new Error(`Layout ${width}px: ${JSON.stringify(layout)}`)
  }
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('È la prima volta?'))?.click())
  const registration = await page.evaluate(() => ({
    code: document.querySelector('#invite-code')?.value,
    title: document.querySelector('.join-form h2')?.textContent,
  }))
  if (registration.code !== code || registration.title !== 'Crea il tuo profilo') throw new Error('Il codice non resta compilato nella registrazione.')
  await page.goto(new URL(`#code=${code}&division=junior`, address).href, { waitUntil: 'networkidle0' })
  await page.waitForSelector('#invite-code')
  const junior = await page.evaluate(() => ({
    code: document.querySelector('#invite-code')?.value,
    title: document.querySelector('.join-form h2')?.textContent,
  }))
  if (junior.code !== code || junior.title !== 'Crea il tuo profilo') throw new Error('Il QR junior non apre la registrazione con codice compilato.')
  if (errors.length) throw new Error(`Errori browser: ${errors.join('; ')}`)
  console.log('OK: QR adulti e junior, codice precompilato, login e registrazione, layout 320/390/430 px.')
} finally { await browser.close() }
