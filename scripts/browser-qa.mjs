import { mkdir, readFile } from 'node:fs/promises'
import puppeteer from 'puppeteer-core'
import { createClient } from '@supabase/supabase-js'

const phase = process.argv[2] ?? 'join'
const inviteKind = process.argv[3] ?? 'testvisualfinal'
const code = (await readFile(`local-secrets/inviti-${inviteKind}.csv`, 'utf8')).trim().split(/\r?\n/)[1]?.split(',')[2]
if (!code) throw new Error('Invito visuale mancante')
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  userDataDir: 'local-secrets/visual-browser', headless: true,
  args: ['--no-sandbox'],
})
await mkdir('docs/screenshots', { recursive: true })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle0' })
  if (phase === 'join') {
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle0' })
    await page.type('#invite-code', code)
    await page.type('#nickname', 'TestVisualFinal')
    await page.type('#holiday', 'Carnevale')
    await (await page.$('#photo')).uploadFile('src/assets/hero.png')
    await page.click('.join-form button[type=submit]')
    await page.waitForSelector('.outfit-form, .leader-card, .mission-list', { timeout: 30000 })
  } else if (phase === 'practice') {
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle0' })
    await page.type('#invite-code', code)
    await page.type('#nickname', 'TestPracticeVisual')
    await page.type('#holiday', 'Carnevale')
    await (await page.$('#photo')).uploadFile('src/assets/hero.png')
    await page.click('.join-form button[type=submit]')
    await page.waitForSelector('.header-actions button[aria-label="Pannello amministratore"]', { timeout: 30000 })
    await page.click('.header-actions button[aria-label="Pannello amministratore"]')
    await page.waitForSelector('.admin-page')
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-actions button')].find((item) => item.textContent?.includes('Avvia prova'))
      if (!(button instanceof HTMLButtonElement)) throw new Error('Pulsante Avvia prova assente')
      button.click()
    })
    await page.waitForSelector('.practice-banner', { timeout: 30000 })
  } else if (phase === 'notifications') {
    await page.waitForSelector('.practice-banner', { timeout: 30000 })
    await page.waitForSelector('.notification-badge', { timeout: 30000 })
    await page.click('.notification-bell')
    await page.waitForSelector('.notifications-list .notification-item', { timeout: 30000 })
    const messages = await page.$$eval('.notification-item', (items) => items.map((item) => item.textContent))
    if (!messages.some((message) => message?.includes('Prova'))) throw new Error('Notifica della prova assente')
    await page.click('.mark-read-button')
    await page.waitForFunction(() => !document.querySelector('.notification-badge'), { timeout: 30000 })
  } else if (phase === 'jollymissions') {
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle0' })
    await page.type('#invite-code', code)
    await page.type('#nickname', 'TestJollyVisual')
    await page.type('#holiday', 'Carnevale')
    await (await page.$('#photo')).uploadFile('src/assets/hero.png')
    await page.click('.join-form button[type=submit]')
    await page.waitForSelector('.header-actions button[aria-label="Pannello amministratore"]', { timeout: 30000 })
    await page.click('.header-actions button[aria-label="Pannello amministratore"]')
    await page.waitForSelector('.admin-page')
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-actions button')].find((item) => item.textContent?.includes('Avvia prova'))
      if (!(button instanceof HTMLButtonElement)) throw new Error('Pulsante Avvia prova assente')
      button.click()
    })
    await page.waitForSelector('.practice-banner', { timeout: 30000 })
    await page.click('.admin-bulk-button')
    await page.waitForFunction(() => document.querySelectorAll('.admin-page .rule-editor .admin-report').length >= 3, { timeout: 30000 })
    const pageText = await page.$eval('.admin-page', (element) => element.textContent)
    if (!pageText?.includes('Regole dei Jolly') || !pageText.includes('Scadenza facoltativa') || !pageText.includes('Missioni assegnate (3)')) throw new Error('Controlli Jolly e missioni incompleti')
  } else if (phase === 'missionplayer') {
    await page.waitForSelector('.bottom-nav', { timeout: 30000 })
    await page.click('.bottom-nav button:nth-child(1)')
    await page.waitForSelector('.mission-claim-form textarea', { timeout: 30000 })
    const missionCount = await page.$$eval('.mission-list .mission', (items) => items.length)
    if (missionCount !== 3) throw new Error(`Attese tre missioni, trovate ${missionCount}`)
  } else if (phase === 'jollyadmin') {
    await page.waitForSelector('.header-actions button[aria-label="Pannello amministratore"]', { timeout: 30000 })
    await page.click('.header-actions button[aria-label="Pannello amministratore"]')
    await page.waitForSelector('.admin-page')
    const pageText = await page.$eval('.admin-page', (element) => element.textContent)
    if (!pageText?.includes('Regole dei Jolly') || !pageText.includes('Scadenza facoltativa') || !pageText.includes('Missioni assegnate (3)')) throw new Error('Controlli Jolly e missioni incompleti')
  } else if (phase === 'varwheelvisual') {
    const gameId = process.argv[4]
    const codes = (await readFile(`local-secrets/inviti-${inviteKind}.csv`, 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
    const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle0' })
    await page.type('#invite-code', codes[0])
    await page.type('#nickname', 'TestVarVisualOwner')
    await page.type('#holiday', 'Carnevale')
    await (await page.$('#photo')).uploadFile('src/assets/hero.png')
    await page.click('.join-form button[type=submit]')
    await page.waitForSelector('.header-actions button[aria-label="Pannello amministratore"]', { timeout: 30000 })
    await page.click('.header-actions button[aria-label="Pannello amministratore"]')
    await page.waitForSelector('.admin-page')
    await page.evaluate(() => [...document.querySelectorAll('.admin-actions button')].find((item) => item.textContent?.includes('Avvia prova'))?.click())
    await page.waitForSelector('.practice-banner', { timeout: 30000 })
    const guest = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } })
    const signed = await guest.auth.signInAnonymously()
    if (signed.error) throw signed.error
    const joined = await guest.rpc('join_game', { p_code: codes[1], p_nickname: 'TestVarVisualGuest', p_holiday: 'Pasqua' })
    if (joined.error) throw joined.error
    const players = await guest.from('players').select('id,nickname').eq('game_id', gameId)
    if (players.error) throw players.error
    const ownerId = players.data.find((item) => item.nickname === 'TestVarVisualOwner')?.id
    if (!ownerId) throw new Error('Owner visuale non trovato')
    const rule = await guest.from('rules').select('id').eq('game_id', gameId).single()
    if (rule.error) throw rule.error
    const reported = await guest.rpc('submit_report', { p_reporter_player_id: joined.data, p_target_player_id: ownerId, p_rule_id: rule.data.id, p_note: 'Prova visuale del VAR' })
    if (reported.error) throw reported.error
    await page.waitForSelector('.bottom-nav .var-nav-badge', { timeout: 30000 })
    await page.click('.bottom-nav .var-nav-button')
    await page.waitForSelector('.quick-var-report', { timeout: 30000 })
    await page.click('.quick-var-options summary')
    await page.click('.quick-var-false input')
    const falseDisabled = await page.$eval('.quick-var-decisions button:last-child', (button) => button.disabled)
    if (!falseDisabled) throw new Error('Penalità falsa senza motivo attiva nella UI')
    await page.click('.header-actions button[aria-label="Pannello amministratore"]')
    await page.waitForSelector('.admin-page')
    await page.evaluate(() => [...document.querySelectorAll('.admin-actions button')].find((item) => item.textContent?.includes('Attiva Ruota'))?.click())
    await page.waitForFunction(() => document.querySelector('.admin-page')?.textContent?.includes('Disattiva Ruota'), { timeout: 30000 })
    await page.select('select[aria-label="Destinatario del giro"]', ownerId)
    await page.evaluate(() => [...document.querySelectorAll('.admin-page button')].find((item) => item.textContent?.includes('Regala un giro'))?.click())
    await page.waitForFunction(() => document.querySelector('.form-notice')?.textContent?.includes('Giri assegnati'), { timeout: 30000 })
  } else if (phase === 'wheelvisual') {
    await page.waitForSelector('.bottom-nav', { timeout: 30000 })
    await page.click('.bottom-nav button:nth-child(1)')
    await page.waitForSelector('.wheel-launch')
    await page.click('.wheel-launch')
    await page.waitForSelector('.wheel-controls button:not([disabled])', { timeout: 30000 })
    await page.click('.wheel-controls button')
    await page.waitForSelector('.wheel-controls button[disabled]')
    const earlyClaim = await page.$('.wheel-claim-form')
    if (earlyClaim) throw new Error('Il risultato della Ruota compare prima della fine dell’animazione')
    await page.waitForSelector('.wheel-claim-form', { timeout: 30000 })
  } else if (phase === 'appealvisual') {
    await page.waitForSelector('.bottom-nav .var-nav-badge', { timeout: 30000 })
    await page.click('.bottom-nav .var-nav-button')
    await page.waitForSelector('.quick-var-report', { timeout: 30000 })
    await page.click('.quick-var-decisions button:first-child')
    await page.waitForFunction(() => !document.querySelector('.quick-var-report'), { timeout: 30000 })
    await page.click('.quick-var-tools button:first-child')
    await page.waitForSelector('.var-appeal-form textarea', { timeout: 30000 })
  } else if (phase === 'vote') {
    await page.waitForSelector('.vote-alert', { timeout: 30000 })
    await page.click('.vote-alert')
    await page.waitForSelector('.vote-page')
  } else if (phase === 'flash') {
    await page.waitForSelector('.flash-alert', { timeout: 30000 })
    await page.click('.flash-alert')
    await page.waitForSelector('.flash-card')
  } else if (phase === 'final') {
    await page.waitForSelector('.final-alert', { timeout: 30000 })
    await page.click('.final-alert')
    await page.waitForSelector('.final-stage')
  } else if (phase === 'board') {
    await page.waitForSelector('.bottom-nav', { timeout: 30000 })
    await page.click('.bottom-nav button:nth-child(2)')
    await page.waitForSelector('.leaderboard-page')
  } else if (phase === 'var') {
    await page.waitForSelector('.bottom-nav', { timeout: 30000 })
    await page.click('.bottom-nav button:nth-child(4)')
    await page.waitForSelector('.var-form input[type=file]')
    const optionCount = await page.$$eval('#rule option', (options) => options.filter((option) => option.value).length)
    if (optionCount < 15) throw new Error(`Elenco VAR incompleto: ${optionCount} regole`)
    const targetValue = await page.$eval('#target', (select) => [...select.options].find((option) => option.value)?.value)
    if (targetValue) {
      await page.select('#target', targetValue)
      const ruleValue = await page.$eval('#rule', (select) => [...select.options].find((option) => option.textContent?.includes('Cappello brutto') && !option.disabled)?.value)
      if (!ruleValue) throw new Error('Bonus outfit non selezionabile per un adulto')
      await page.select('#rule', ruleValue)
      await page.waitForSelector('.report-score-preview')
      const preview = await page.$eval('.report-score-preview', (element) => element.textContent)
      if (!preview?.includes('+5') || !preview.includes('+3')) throw new Error('Anteprima punti VAR errata')
    }
  } else if (phase === 'profile') {
    await page.waitForSelector('.bottom-nav', { timeout: 30000 })
    await page.click('.bottom-nav button:nth-child(5)')
    await page.waitForSelector('.profile-form')
    await page.$eval('#profile-name', (input) => { input.value = 'TestProfileUpdated'; input.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.$eval('#profile-holiday', (input) => { input.value = 'Pasqua'; input.dispatchEvent(new Event('input', { bubbles: true })) })
    await (await page.$('#profile-photo')).uploadFile('src/assets/hero.png')
    await page.click('.profile-form button[type=submit]')
    await page.waitForFunction(() => document.querySelector('.profile-preview strong')?.textContent === 'TestProfileUpdated', { timeout: 30000 })
  } else if (phase === 'wheel') {
    await page.waitForSelector('.wheel-launch', { timeout: 30000 })
    await page.click('.wheel-launch')
    await page.waitForSelector('.wheel-page')
    const disabled = await page.$eval('.wheel-controls button', (button) => button.disabled)
    if (!disabled) throw new Error('La Ruota di anteprima non deve poter assegnare punti')
  } else if (phase === 'outfit') {
    await page.waitForSelector('.outfit-cta', { timeout: 30000 })
    await page.click('.outfit-cta')
    await page.waitForSelector('.outfit-form')
    await page.click('.outfit-choice input[type=checkbox]')
    await page.click('.outfit-form button[type=submit]')
    await page.waitForSelector('.outfit-pending', { timeout: 30000 })
  } else if (phase === 'guide') {
    await page.goto('http://127.0.0.1:5173/guida.html', { waitUntil: 'networkidle0' })
    await page.waitForSelector('main ol li')
    const steps = await page.$$eval('main ol li', (items) => items.length)
    if (steps !== 6) throw new Error('La guida rapida deve avere sei passi')
  } else throw new Error(`Fase ignota: ${phase}`)

  for (const width of [320, 390, 430]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 1 })
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      tinyButtons: [...document.querySelectorAll('button')].filter((button) => {
        const box = button.getBoundingClientRect()
        return box.width > 0 && box.height > 0 && (box.width < 44 || box.height < 44)
      }).map((button) => button.textContent?.trim().slice(0, 30)),
    }))
    if (metrics.overflow || metrics.tinyButtons.length) throw new Error(`${phase} ${width}px: ${JSON.stringify(metrics)}`)
    await page.screenshot({ path: `docs/screenshots/${phase}-${width}.png`, fullPage: true })
  }
  if (phase === 'final') {
    for (let index = 0; index < 5; index++) await page.click('.final-controls button:last-child')
    await page.screenshot({ path: 'docs/screenshots/final-winner-mobile.png', fullPage: true })
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
    await page.click('.tv-button')
    await page.screenshot({ path: 'docs/screenshots/final-winner-tv.png', fullPage: true })
  }
  if (phase === 'board') {
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
    await page.click('.leaderboard-page .tv-button')
    await page.screenshot({ path: 'docs/screenshots/board-tv.png', fullPage: true })
  }
  if (errors.length) throw new Error(`Errori pagina: ${errors.join('; ')}`)
  console.log(`OK: ${phase}, 320/390/430 px senza overflow o pulsanti piccoli.`)
} finally { await browser.close() }
