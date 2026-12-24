import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import QRCode from 'qrcode'
import puppeteer from 'puppeteer-core'

const address = 'https://puccioludovica-png.github.io/fantavigilia/'
const rows = (await readFile('local-secrets/inviti-official.csv', 'utf8')).trim().split(/\r?\n/).slice(1)
const invitations = rows.map((row) => {
  const [division, label, code] = row.split(',')
  if (!/^(adulti|junior)$/.test(division) || !/^FV[A-Z2-9]{12}$/.test(code)) throw new Error('Invito non valido')
  return { division, label, code }
})
if (invitations.length !== 18 || new Set(invitations.map(({ code }) => code)).size !== invitations.length) {
  throw new Error('Attesi 18 codici ufficiali distinti.')
}

const escapeHtml = (value) => value.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character])
const pages = await Promise.all(invitations.map(async ({ division, label, code }) => {
  const link = `${address}#code=${code}&division=${division}`
  const qr = await QRCode.toDataURL(link, {
    errorCorrectionLevel: 'H', margin: 3, width: 900,
    color: { dark: '#321768', light: '#FFFFFF' },
  })
  return `<section class="page">
    <div class="brand">✦ Fanta<span>Vigilia</span></div>
    <p class="date">24 dicembre 2026 · Tutte le feste tranne Natale</p>
    <h1>${escapeHtml(label)}</h1>
    <p class="division">${division === 'junior' ? 'CLASSIFICA JUNIOR' : 'CLASSIFICA ADULTI'}</p>
    <img src="${qr}" alt="QR personale di ${escapeHtml(label)}" />
    <strong class="code">${code}</strong>
    <p class="help">Scansiona il QR: l’app si apre con il codice già compilato.<br />Conserva questo codice per rientrare.</p>
    ${division === 'junior' ? '<p class="junior">Un adulto deve accedere prima con il proprio codice.</p>' : ''}
  </section>`
}))
const html = `<!doctype html><html lang="it"><head><meta charset="utf-8" /><title>Inviti personali FantaVigilia</title><style>
  @page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}
  body{font-family:Arial,sans-serif;color:#30185b;background:#fff9ef}
  .page{width:210mm;height:297mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:20mm;break-after:page;page-break-after:always}
  .page:last-child{break-after:auto;page-break-after:auto}
  .brand{font-size:32pt;font-weight:900;letter-spacing:-.05em}.brand span{color:#ed3b96}
  .date{font-size:13pt;margin:8mm 0 15mm;color:#665379}
  h1{font-size:28pt;margin:0 0 3mm}.division{font-size:13pt;font-weight:900;letter-spacing:.1em;color:#ed3b96;margin:0 0 10mm}
  img{width:110mm;height:110mm;display:block;margin:0 auto 9mm}
  .code{font-size:27pt;letter-spacing:.12em;white-space:nowrap}
  .help{font-size:15pt;line-height:1.45;margin:10mm 0 0}.junior{font-size:13pt;color:#ed3b96;font-weight:700;margin:5mm 0 0}
  </style></head><body>${pages.join('')}</body></html>`

const htmlPath = resolve('local-secrets/inviti-official-singoli.html')
const pdfPath = resolve('local-secrets/inviti-official-singoli.pdf')
await writeFile(htmlPath, html)
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true, args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' })
  await page.pdf({ path: pdfPath, format: 'A4', printBackground: true, preferCSSPageSize: true })
} finally {
  await browser.close()
}
console.log(`Creato PDF con ${invitations.length} pagine: ${pdfPath}`)
