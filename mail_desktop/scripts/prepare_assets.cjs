'use strict'

// Package a desktop-only copy. The website and email templates keep their originals.
const fs = require('node:fs/promises')
const path = require('node:path')
const sharp = require('sharp')

const tauri = path.resolve(__dirname, '../src-tauri')
const dist = path.resolve(__dirname, '../../mail_frontend/dist')
const output = path.join(tauri, 'target/desktop-assets')
const excluded = new Set(['.vite', 'robots.txt', 'sitemap.xml', 'assets/email-reach'])

function chunk(type, body) {
  const header = Buffer.alloc(8)
  header.write(type, 0, 4, 'ascii')
  header.writeUInt32BE(body.length + 8, 4)
  return Buffer.concat([header, body])
}

// Preserve every icon slot and its pixel dimensions, including Retina variants.
// ICNS records and the table of contents both carry the compressed record sizes.
async function compactIcon(source) {
  if (source.toString('ascii', 0, 4) !== 'icns' || source.readUInt32BE(4) !== source.length) {
    throw new Error('Invalid macOS icon')
  }
  const entries = []
  for (let pos = 8; pos < source.length;) {
    const size = source.readUInt32BE(pos + 4)
    if (size < 8 || pos + size > source.length) throw new Error('Invalid ICNS record')
    const type = source.toString('ascii', pos, pos + 4)
    const body = source.subarray(pos + 8, pos + size)
    pos += size
    if (type === 'TOC ') continue
    let data = body
    if (['ic08', 'ic09', 'ic10', 'ic13', 'ic14'].includes(type) && body.readUInt32BE(0) === 0x89504e47) {
      const compressed = await sharp(body).png({
        palette: true, colours: 256, compressionLevel: 9, effort: 8, dither: 0.45,
      }).toBuffer()
      if (compressed.length < data.length) data = compressed
    }
    entries.push(chunk(type, data))
  }
  if (!entries.length) throw new Error('Empty macOS icon')
  const index = chunk('TOC ', Buffer.concat(entries.map(item => item.subarray(0, 8))))
  return chunk('icns', Buffer.concat([index, ...entries]))
}

async function prepare(source, destination, icon) {
  const manifest = JSON.parse(await fs.readFile(path.join(source, '.vite/manifest.json'), 'utf8'))
  const logo = manifest['src/assets/img/logo.png']?.file
  if (!/^assets\/logo-[\w-]+\.png$/.test(logo)) throw new Error('Missing desktop logo in Vite manifest')

  const web = path.join(destination, 'web')
  const thumbnails = new Map([[logo, 192], ['assistant-cat.png', 256]])
  await fs.rm(web, { recursive: true, force: true })
  await fs.mkdir(web, { recursive: true })
  await fs.cp(source, web, {
    recursive: true,
    filter(file) {
      const name = path.relative(source, file).split(path.sep).join('/')
      return !excluded.has(name) && !thumbnails.has(name)
    },
  })
  for (const [file, width] of thumbnails) {
    await sharp(path.join(source, file))
      .resize({ width, withoutEnlargement: true })
      .png({ compressionLevel: 9, adaptiveFiltering: true })
      .toFile(path.join(web, file))
  }
  await fs.writeFile(path.join(destination, 'icon.icns'), await compactIcon(await fs.readFile(icon)))
}

module.exports = { prepare, compactIcon }

if (require.main === module) {
  prepare(dist, output, path.join(tauri, 'icons/icon.icns')).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
