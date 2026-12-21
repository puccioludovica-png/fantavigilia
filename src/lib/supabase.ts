import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const isConfigured = Boolean(url && key)
export const supabase = createClient(url || 'https://placeholder.supabase.co', key || 'placeholder')

export async function uploadProfilePhoto(gameId: string, playerId: string, file: File) {
  if (!isConfigured) throw new Error('Supabase non configurato')
  const previous = await supabase.from('players').select('photo_path').eq('id', playerId).single()
  if (previous.error) throw previous.error
  const image = new Image()
  const objectUrl = URL.createObjectURL(file)
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Immagine non leggibile. Prova con una foto JPEG o PNG.'))
      image.src = objectUrl
    })
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 512
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Impossibile elaborare la foto')
    context.drawImage(image, (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2, side, side, 0, 0, 512, 512)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Foto non salvata')), 'image/jpeg', 0.82))
    const path = `${gameId}/${playerId}/${crypto.randomUUID()}.jpg`
    const upload = await supabase.storage.from('profile-photos').upload(path, blob, {
      contentType: 'image/jpeg', upsert: false,
    })
    if (upload.error) throw upload.error
    const update = await supabase.from('players').update({ photo_path: path }).eq('id', playerId)
    if (update.error) {
      await supabase.storage.from('profile-photos').remove([path])
      throw update.error
    }
    if (previous.data.photo_path) {
      await supabase.storage.from('profile-photos').remove([previous.data.photo_path])
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function uploadReportEvidence(gameId: string, playerId: string, file: File): Promise<string> {
  if (!isConfigured) throw new Error('Supabase non configurato')
  const image = new Image()
  const objectUrl = URL.createObjectURL(file)
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Foto non leggibile. Prova con JPEG o PNG.'))
      image.src = objectUrl
    })
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Impossibile elaborare la foto')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Foto non salvata')), 'image/jpeg', 0.8))
    const path = `${gameId}/${playerId}/${crypto.randomUUID()}.jpg`
    const upload = await supabase.storage.from('report-evidence').upload(path, blob, {
      contentType: 'image/jpeg', upsert: false,
    })
    if (upload.error) throw upload.error
    return path
  } finally { URL.revokeObjectURL(objectUrl) }
}
