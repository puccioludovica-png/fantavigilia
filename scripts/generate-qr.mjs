import QRCode from 'qrcode'

const address = 'https://puccioludovica-png.github.io/fantavigilia/'
await QRCode.toFile('docs/FantaVigilia-QR.png', address, {
  errorCorrectionLevel: 'H',
  margin: 3,
  width: 1024,
  color: { dark: '#321768', light: '#FFF9EF' },
})
console.log(`QR creato: docs/FantaVigilia-QR.png → ${address}`)
