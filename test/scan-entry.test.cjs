const test = require('node:test')
const assert = require('node:assert/strict')
const load = require('./load-typescript.cjs')

function scanner(response, route = 'pages/index/index') {
  const calls = { queries: [], navigation: [], toasts: [], loading: 0, scans: 0 }
  const wx = {
    getSystemInfoSync: () => ({ platform: 'ios' }),
    scanCode: async options => {
      calls.scans++
      // 微信默认同时识别二维码和小程序码；显式 qrCode 不包含 wxCode。
      const types = options.scanType || ['barCode', 'qrCode', 'wxCode']
      const requiredType = response.scanType === 'WX_CODE' ? 'wxCode' : 'qrCode'
      assert.ok(types.includes(requiredType), `扫码配置必须允许 ${requiredType}`)
      return response
    },
    cloud: { callFunction: async options => {
      calls.queries.push(options)
      return { result: { exhibit: { exhibitId: options.data.exhibitId, name: '展品', text: '介绍' } } }
    } },
    showLoading: () => { calls.loading++ },
    hideLoading: () => { calls.loading-- },
    showToast: options => { calls.toasts.push(options) },
    navigateTo: options => { calls.navigation.push({ ...options, replace: false }); options.complete() },
    redirectTo: options => { calls.navigation.push({ ...options, replace: true }); options.complete() },
  }
  const { scanToExhibit } = load('miniprogram/utils/scan.ts', {
    wx, getCurrentPages: () => [{ route }],
  })
  return { scanToExhibit, calls }
}

test('应用内识别 WX_CODE，优先从 path 的 scene 查询并打开对应展品', async () => {
  const { scanToExhibit, calls } = scanner({
    scanType: 'WX_CODE',
    path: 'pages/exhibit/exhibit?scene=exhibit-002',
    result: 'https://weixin.qq.com/a/opaque-code',
  })
  await scanToExhibit()
  assert.equal(calls.queries.length, 1)
  assert.equal(calls.queries[0].name, 'getExhibits')
  assert.equal(calls.queries[0].data.exhibitId, 'exhibit-002')
  assert.equal(calls.navigation.length, 1)
  assert.equal(calls.navigation[0].url, '/pages/exhibit/exhibit?id=exhibit-002')
  assert.equal(calls.navigation[0].replace, false)
  assert.equal(calls.toasts.length, 0)
  assert.equal(calls.loading, 0)
})

test('应用内可连续扫描小程序码；详情页继续扫码替换为新展品', async () => {
  const { scanToExhibit, calls } = scanner({
    scanType: 'WX_CODE', path: 'pages/exhibit/exhibit?scene=EX%2F01%26v', result: '',
  }, 'pages/exhibit/exhibit')
  await scanToExhibit()
  await scanToExhibit()
  assert.equal(calls.scans, 2)
  assert.equal(calls.navigation.length, 2)
  for (const query of calls.queries) assert.equal(query.data.exhibitId, 'EX/01&v')
  for (const navigation of calls.navigation) {
    assert.equal(navigation.url, '/pages/exhibit/exhibit?id=EX%2F01%26v')
    assert.equal(navigation.replace, true)
  }
  assert.equal(calls.toasts.length, 0)
  assert.equal(calls.loading, 0)
})

test('默认扫码配置仍可识别已有普通展品标签', async () => {
  const { scanToExhibit, calls } = scanner({ scanType: 'QR_CODE', result: 'exhibit-001' })
  await scanToExhibit()
  assert.equal(calls.navigation[0].url, '/pages/exhibit/exhibit?id=exhibit-001')
  assert.equal(calls.toasts.length, 0)
})

test('微信扫一扫传入 scene 与应用内扫码跳转 id 加载同一展品', async () => {
  for (const id of ['exhibit-002', 'EX/01&v']) {
    const { scanToExhibit, calls } = scanner({
      scanType: 'WX_CODE', path: `pages/exhibit/exhibit?scene=${encodeURIComponent(id)}`, result: '',
    })
    await scanToExhibit()
    assert.equal(calls.navigation.length, 1)
    const internalId = decodeURIComponent(calls.navigation[0].url.split('?id=')[1])
    for (const query of [{ scene: encodeURIComponent(id) }, { id: internalId }]) {
      let definition
      const queries = []
      load('miniprogram/pages/exhibit/exhibit.ts', {
        Component: options => { definition = options },
        wx: {
          getStorageSync: () => [], setStorageSync() {}, showShareMenu() {},
          cloud: { callFunction: async options => {
            queries.push(options)
            return { result: { exhibit: { exhibitId: id, name: '展品', text: '介绍' } } }
          } },
        },
      })
      const page = { data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch) } }
      Object.assign(page, definition.methods)
      await page.onLoad(query)
      assert.equal(queries.length, 1)
      assert.equal(queries[0].data.exhibitId, id)
      assert.equal(page.data.exhibit.id, id)
      assert.equal(page.data.loading, false)
      assert.equal(page.data.loadFailed, false)
      assert.equal(page.data.notFound, false)
    }
  }
})
