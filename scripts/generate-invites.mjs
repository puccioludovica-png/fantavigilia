import { randomInt } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'

const [gameId, kind = 'test', adultCountText = '1', juniorCountText = '0'] = process.argv.slice(2)
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(gameId ?? '')) {
  throw new Error('Passa l’ID della partita come primo argomento.')
}
if (!/^[a-z0-9-]+$/i.test(kind)) throw new Error('Etichetta non valida.')
const adultCount = Number(adultCountText)
const juniorCount = Number(juniorCountText)
if (![adultCount, juniorCount].every((n) => Number.isInteger(n) && n >= 0 && n <= 30)) {
  throw new Error('Numeri di inviti non validi.')
}

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const code = () => 'FV' + Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('')
const adminRoles = kind === 'official' ? ['owner', 'admin'] : ['testpractice', 'testquickvar'].includes(kind) ? ['owner'] : ['testactions', 'testwheel', 'testflash', 'testflash2', 'testvotes', 'testsecret', 'testevidence', 'testoutfit'].includes(kind) ? ['admin'] : []
if (adminRoles.length > adultCount) throw new Error('Servono abbastanza inviti adulti per gli amministratori.')
const invitations = [
  ...Array.from({ length: adultCount }, (_, index) => ({ division: 'adulti', label: adminRoles[index] === 'owner' ? 'Organizzatrice' : adminRoles[index] === 'admin' ? 'Co-amministratore' : `Adulto ${String(index + 1).padStart(2, '0')}`, role: adminRoles[index] ?? null })),
  ...Array.from({ length: juniorCount }, (_, index) => ({ division: 'junior', label: `Junior ${String(index + 1).padStart(2, '0')}`, role: null })),
].map((item) => ({ ...item, code: code() }))

await mkdir('local-secrets', { recursive: true })
const stem = `local-secrets/inviti-${kind}`
const csv = ['divisione,etichetta,codice', ...invitations.map(({ division, label, code: value }) => `${division},${label},${value}`)].join('\n') + '\n'
const sql = invitations.map(({ division, label, role, code: value }) =>
  `insert into private.invitation_codes (game_id, code_hash, division, label, admin_role) values ('${gameId}', encode(extensions.digest('${value}'::bytea, 'sha256'), 'hex'), '${division}', '${label}', ${role ? `'${role}'` : 'null'});`
).join('\n') + '\n'
await writeFile(`${stem}.csv`, csv, { flag: 'wx' })
await writeFile(`${stem}.sql`, sql, { flag: 'wx' })
console.log(`Creati ${invitations.length} codici in ${stem}.csv; applica ${stem}.sql al database.`)
