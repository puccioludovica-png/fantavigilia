import { readFile } from 'node:fs/promises'
import puppeteer from 'puppeteer-core'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const nickname = process.argv[2] ?? 'TestVisualFinal'
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', userDataDir: 'local-secrets/visual-browser', headless: true, args: ['--no-sandbox'] })
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle0' })
  const session = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.startsWith('sb-') && item.endsWith('-auth-token'))
    return key ? JSON.parse(localStorage.getItem(key)) : null
  })
  if (!session) throw new Error('Sessione visuale mancante')
  const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } })
  const auth = await supabase.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token })
  if (auth.error) throw auth.error
  const players = await supabase.from('players').select('photo_path').eq('nickname', nickname)
  if (players.error) throw players.error
  const paths = players.data.map((player) => player.photo_path).filter(Boolean)
  if (paths.length) {
    const removed = await supabase.storage.from('profile-photos').remove(paths)
    if (removed.error) throw removed.error
  }
  console.log(`Foto visuali eliminate: ${paths.length}`)
} finally { await browser.close() }
