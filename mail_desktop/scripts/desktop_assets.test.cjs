'use strict'

// Post-build checks for the exact directory embedded by Tauri.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const sharp = require('sharp')
const config = require('../src-tauri/tauri.conf.json')

const frontend = path.resolve(__dirname, '../../mail_frontend')
const dist = path.join(frontend, 'dist')
const manifest = require(path.join(dist, '.vite/manifest.json'))
const web = path.resolve(__dirname, '../src-tauri', config.build.frontendDist)
const logo = manifest['src/assets/img/logo.png'].file

test('desktop keeps all application assets and excludes website-only files', () => {
  assert.equal(web, path.resolve(__dirname, '../src-tauri/target/desktop-assets/web'))
  for (const name of ['.vite', 'robots.txt', 'sitemap.xml', 'assets/email-reach']) {
    assert.ok(!fs.existsSync(path.join(web, name)), name)
  }
  const files = new Set(['index.html'])
  for (const entry of Object.values(manifest)) {
    for (const file of [entry.file, ...(entry.css || []), ...(entry.assets || [])]) files.add(file)
  }
  for (const file of files) {
    if (file === logo || file === 'assistant-cat.png') continue
    const content = fs.readFileSync(path.join(web, file))
    assert.ok(content.equals(fs.readFileSync(path.join(dist, file))), file)
    if (/\.(html|css|js)$/.test(file)) {
      assert.doesNotMatch(content.toString('utf8'), /assets\/email-reach\//, file)
    }
  }
})

test('website originals, help images and download QR code are unchanged', () => {
  const originals = [
    [logo, 'src/assets/img/logo.png'],
    ['assistant-cat.png', 'public/assistant-cat.png'],
    ['assets/email-reach/desktop_logo.png', 'public/assets/email-reach/desktop_logo.png'],
  ]
  for (const [file, source] of originals) {
    assert.ok(fs.readFileSync(path.join(dist, file)).equals(fs.readFileSync(path.join(frontend, source))), file)
  }
  const help = fs.readdirSync(path.join(dist, 'help-center'), { recursive: true, withFileTypes: true })
  const files = help.filter(item => item.isFile()).map(item => path.relative(dist, path.join(item.parentPath, item.name)))
  assert.ok(files.length > 0)
  for (const file of [...files, manifest['src/assets/img/wx_program.jpg'].file]) {
    assert.ok(fs.readFileSync(path.join(web, file)).equals(fs.readFileSync(path.join(dist, file))), file)
  }
})

test('desktop thumbnails retain transparency and aspect ratio', async () => {
  for (const [file, width] of [[logo, 192], ['assistant-cat.png', 256]]) {
    const original = path.join(dist, file)
    const target = path.join(web, file)
    const src = await sharp(original).metadata()
    const image = await sharp(target).metadata()
    assert.equal(image.width, Math.min(src.width, width))
    assert.equal(image.height, Math.round(src.height * image.width / src.width))
    assert.equal(image.hasAlpha, true)
    assert.ok(fs.statSync(target).size < fs.statSync(original).size, file)
  }
})
