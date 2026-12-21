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
const cards = await Promise.all(invitations.map(async ({ division, label, code }) => {
  const qr = await QRCode.toDataURL(`${address}#code=${code}&division=${division}`, { errorCorrectionLevel: 'H', margin: 2, width: 360, color: { dark: '#321768', light: '#FFF9EF' } })
  return `<article class="card"><div class="top"><span>✦ Fanta<span class="pink">Vigilia</span></span><b>${division === 'junior' ? 'JUNIOR' : 'ADULTI'}</b></div><h2>${label}</h2><p>24 dicembre 2026 · Tutte le feste tranne Natale</p><img src="${qr}" alt="QR personale" /><strong>${code}</strong><small>Scansiona il QR oppure apri il sito e inserisci il codice.<br/>${division === 'junior' ? 'Un adulto deve entrare prima con il proprio codice.' : 'Conserva il codice: serve per rientrare da un altro telefono.'}</small></article>`
}))
const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"/><title>Inviti FantaVigilia 2026</title><style>@page{size:A4;margin:11mm}*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;color:#30185b;background:#fff}.sheet{display:grid;grid-template-columns:1fr 1fr;gap:7mm}.card{height:81mm;border:2px solid #321768;border-radius:16px;padding:12px;break-inside:avoid;text-align:center;display:flex;flex-direction:column;align-items:center}.top{width:100%;display:flex;justify-content:space-between;align-items:center;font-size:17px;font-weight:900}.pink{color:#ed3b96}.top b{font-size:10px;background:#ffdf46;padding:6px;border-radius:7px}.card h2{margin:7px 0 2px;font-size:18px}.card p{margin:0;font-size:10px;color:#625278}.card img{width:39mm;height:39mm;margin:4px 0 0}.card strong{font-size:18px;letter-spacing:2px}.card small{font-size:9px;line-height:1.3;margin-top:3px;color:#625278}</style></head><body><main class="sheet">${cards.join('')}</main></body></html>`
const file = resolve('local-secrets/inviti-official.html')
await writeFile(file, html)
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] })
try {
  const page = await browser.newPage()
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' })
  await page.pdf({ path: resolve('local-secrets/inviti-official.pdf'), format: 'A4', printBackground: true })
} finally { await browser.close() }
console.log(`Creati ${invitations.length} inviti personali in local-secrets/inviti-official.pdf`)
