const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const load = require('./load-typescript.cjs')

const read = filename => fs.readFileSync(path.join(__dirname, '..', filename), 'utf8')

test('首页禁用滚动，背景固定铺满单屏，不再用图片比例撑高页面', () => {
  const config = JSON.parse(read('miniprogram/pages/index/index.json'))
  const markup = read('miniprogram/pages/index/index.wxml')
  const styles = read('miniprogram/pages/index/index.wxss')
  assert.equal(config.disableScroll, true)
  assert.match(markup, /class="home-art"[^>]*mode="aspectFill"/)
  assert.match(styles, /\.home\s*\{[^}]*position: fixed;[^}]*top: 0;[^}]*right: 0;[^}]*bottom: 0;[^}]*left: 0;/)
  assert.match(styles, /\.home-art\s*\{[^}]*width: 100%;[^}]*height: 100%;/)
  assert.doesNotMatch(styles, /min-height|221vw/)
  assert.doesNotMatch(markup, /illustration-space/)
  assert.match(markup, /bindtap="onScan"/)
  assert.match(markup, /bindtap="onBrowseAll"/)
})

test('专题详情移除顶部动物图，保留文字、展品目录和主题选择页图标', () => {
  const markup = read('miniprogram/pages/list/list.wxml')
  assert.doesNotMatch(markup, /hero-image|theme\.cover|theme\.image/)
  assert.match(markup, /theme\.description/)
  assert.match(markup, /本区展品目录/)
  assert.match(read('miniprogram/pages/themes/themes.wxml'), /class="theme-icon" src="{{item.image}}"/)
  assert.doesNotMatch(read('miniprogram/pages/list/list.ts'), /heroFailed|onHeroError/)
})

test('后台仅提供正式版小程序码入口、下载和批量导出，不再依赖普通二维码库', () => {
  const view = read('admin/src/views/ExhibitListView.vue')
  assert.doesNotMatch(view, /普通二维码|qrMode|genTextQR|from 'qrcode'|qrcode-text/)
  assert.match(view, /function openQR\([\s\S]*?loadMpQR\(\)/)
  assert.match(view, /fetchExhibitQRCode\(qrTarget.value.exhibitId, 'release'\)/)
  assert.match(view, /a.download = `qrcode-mp-\$\{qrTarget.value.exhibitId\}\.png`/)
  assert.match(view, /批量导出小程序码/)
  const manifest = JSON.parse(read('admin/package.json'))
  assert.equal(manifest.dependencies.qrcode, undefined)
  assert.equal(manifest.devDependencies['@types/qrcode'], undefined)
})

test('单个与批量小程序码均调用云函数正式版接口，批量失败仍可保留成功项', async () => {
  const calls = []
  const api = load('admin/src/cloudbase.ts', {}, {
    './config': { CLOUD_ENV: 'test', CLOUD_REGION: 'test' },
    '@cloudbase/js-sdk': { init: () => ({
      auth: {}, database: () => ({}),
      callFunction: async request => {
        calls.push(request)
        return { result: request.data.exhibitId === 'broken'
          ? { ok: false, error: '生成失败' }
          : { ok: true, contentType: 'image/png', base64: 'aW1hZ2U=' } }
      },
    }) },
  })
  assert.equal(await api.fetchExhibitQRCode('EX-01'), 'data:image/png;base64,aW1hZ2U=')
  const { collectQrCodes } = load('admin/src/utils/qrExport.ts', {}, {
    '../cloudbase': api, jszip: {}, 'file-saver': {},
  })
  const result = await collectQrCodes([{ exhibitId: 'EX-02' }, { exhibitId: 'broken' }])
  assert.equal(result.ok.length, 1)
  assert.equal(result.ok[0].exhibit.exhibitId, 'EX-02')
  assert.equal(result.failed.length, 1)
  assert.equal(result.failed[0].item.exhibitId, 'broken')
  assert.equal(calls.length, 3)
  for (const call of calls) {
    assert.equal(call.name, 'getExhibitQRCode')
    assert.equal(call.data.envVersion, 'release')
  }
})
