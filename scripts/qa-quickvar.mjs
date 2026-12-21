import { mkdir, readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'
import puppeteer from 'puppeteer-core'

const gameId = process.argv[2]
const kind = process.argv[3] ?? 'testquickvar'
if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(gameId ?? '')) throw new Error('Serve l’ID di una partita temporanea.')
const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const codes = (await readFile(`local-secrets/inviti-${kind}.csv`, 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
const client = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const check = (result) => { if (result.error) throw result.error; return result.data }
const owner = client(), guest = client()

check(await owner.auth.signInAnonymously())
check(await guest.auth.signInAnonymously())
const ownerId = check(await owner.rpc('join_game', { p_code: codes[0], p_nickname: 'TestQuickVarOwner', p_holiday: 'Pasqua' }))
const guestId = check(await guest.rpc('join_game', { p_code: codes[1], p_nickname: 'TestQuickVarGuest', p_holiday: 'Halloween' }))
const fixture = check(await owner.from('games').select('title').eq('id', gameId).single())
if (!fixture.title.startsWith('TestQuickVar ')) throw new Error('La partita non è una fixture temporanea.')
check(await owner.rpc('start_practice', { p_game_id: gameId }))
const rule = check(await owner.from('rules').select('id').eq('game_id', gameId).single())
check(await guest.rpc('submit_report', { p_reporter_player_id: guestId, p_target_player_id: ownerId, p_rule_id: rule.id, p_note: 'Segnalazione di prova per il layout.' }))

const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] })
try {
  const page = await browser.newPage()
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await page.goto('https://puccioludovica-png.github.io/fantavigilia/', { waitUntil: 'networkidle0' })
  const session = check(await owner.auth.getSession()).session
  const storageKey = `sb-${new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`
  await page.evaluate((key, value) => localStorage.setItem(key, JSON.stringify(value)), storageKey, session)
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.bottom-nav .var-nav-badge', { timeout: 30000 })
  await page.click('.bottom-nav .var-nav-button')
  await page.waitForSelector('.quick-var-report', { timeout: 30000 })
  const actions = await page.$$eval('.quick-var-report .quick-var-decisions button', (buttons) => buttons.map((button) => ({ text: button.textContent?.trim(), disabled: button.disabled })))
  if (actions.length !== 2 || actions[0].text !== 'Accetta' || actions[1].text !== 'Rifiuta segnalazione' || actions.some((button) => button.disabled)) throw new Error(`Azioni VAR inattese: ${JSON.stringify(actions)}`)
  if (await page.$('.admin-page')) throw new Error('Le configurazioni compaiono nel VAR rapido.')
  await page.click('.quick-var-options summary')
  await page.click('.quick-var-false input')
  if (await page.$eval('.quick-var-decisions button:last-child', (button) => !button.disabled)) throw new Error('Penalità falsa senza motivazione attiva.')
  await page.type('.quick-var-options input[type=text]', 'Segnalazione inventata nella prova')
  if (!(await page.$eval('.quick-var-decisions button:last-child', (button) => !button.disabled))) throw new Error('Rifiuto con motivazione non disponibile.')
  await page.click('.quick-var-false input')

  await mkdir('docs/screenshots', { recursive: true })
  for (const width of [320, 390, 430]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 1 })
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      smallButtons: [...document.querySelectorAll('button')].filter((button) => { const rect = button.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44) }).map((button) => button.textContent?.trim().slice(0, 30)),
    }))
    if (metrics.overflow || metrics.smallButtons.length) throw new Error(`${width}px: ${JSON.stringify(metrics)}`)
    await page.screenshot({ path: `docs/screenshots/quickvar-${width}.png`, fullPage: true })
  }
  await page.click('.quick-var-decisions button:first-child')
  await page.waitForFunction(() => !document.querySelector('.quick-var-report'), { timeout: 30000 })
  const scores = check(await owner.from('score_entries').select('player_id,delta').eq('game_id', gameId).eq('source_type', 'report'))
  if (!scores.some((entry) => entry.player_id === ownerId) || !scores.some((entry) => entry.player_id === guestId && entry.delta === 3)) throw new Error('Accettazione VAR senza punti attesi.')
  if (pageErrors.length) throw new Error(`Errori pagina: ${pageErrors.join('; ')}`)
  console.log('OK: VAR rapido 320/390/430 px, badge privato, due azioni, penalità protetta e punti aggiornati.')
} finally { await browser.close() }
