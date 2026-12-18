const test = require('node:test')
const assert = require('node:assert/strict')
const load = require('./load-typescript.cjs')

function adminApi() {
  const writes = []
  const db = { collection: () => ({
    where: () => ({ count: async () => ({ total: 0 }) }),
    add: async doc => { writes.push(doc) },
    doc: () => ({ update: async doc => { writes.push(doc) } }),
  }) }
  const api = load('admin/src/cloudbase.ts', {}, {
    './config': { CLOUD_ENV: 'test', CLOUD_REGION: 'test' },
    '@cloudbase/js-sdk': { init: () => ({ auth: {}, database: () => db }) },
  })
  return { api, writes }
}

test('后台持久化全部展品配置，详情页读取相同的四项特点', async () => {
  const { api, writes } = adminApi()
  const record = {
    _id: 'database-id', exhibitId: 'EX-01', name: '儒艮', themeId: 'dugong',
    summary: '海草床中的海洋美人鱼', bodyLength: '2.4–3.0 m', diet: '浅海海草', lifespan: '约 70 年', habitat: '北部湾海草床',
    protectionLevel: '国家一级保护动物', text: '完整的详细文字介绍',
    audioUrl: 'https://example.test/audio.mp3', videoUrl: '', images: ['https://example.test/dugong.jpg'], image: '',
  }
  await api.createExhibit(record)
  assert.equal(writes.length, 1)
  assert.equal(writes[0]._id, undefined)
  for (const field of ['bodyLength', 'diet', 'lifespan', 'habitat', 'summary', 'text', 'audioUrl', 'videoUrl', 'protectionLevel']) assert.equal(writes[0][field], record[field])
  const service = load('miniprogram/services/exhibit.ts', { wx: { cloud: { callFunction: async () => ({ result: { exhibit: writes[0] } }) } } })
  const result = await service.getExhibitById('EX-01')
  assert.equal(result.facts.map(f => f.label).join(), '体长,食性,寿命,栖息地')
  assert.equal(result.facts.map(f => f.value).join('|'), [record.bodyLength, record.diet, record.lifespan, record.habitat].join('|'))
  assert.equal(result.videoUrl, '')
})

test('写入校验主题与 30 字简介，批量归类及媒体更新不会覆盖其他字段', async () => {
  const { api, writes } = adminApi()
  await assert.rejects(api.createExhibit({ exhibitId: 'a', name: 'a' }), /主题/)
  await assert.rejects(api.updateExhibit({ _id: 'a', themeId: 'bad' }), /主题/)
  await assert.rejects(api.updateExhibit({ _id: 'a', summary: '字'.repeat(31) }), /30 字/)
  await api.updateExhibit({ _id: 'a', summary: '字'.repeat(30) })
  const result = await api.assignThemeBatch([{ _id: 'a' }, { _id: 'b' }], 'turtle')
  assert.equal(result.ok.length, 2)
  assert.equal(JSON.stringify(writes[1]), '{"themeId":"turtle"}')
  await api.updateExhibit({ _id: 'a', images: [], image: 'https://example.test/old.jpg' })
  assert.equal(writes.at(-1).image, '')
  assert.equal(writes.at(-1).images.length, 0)
})

test('CSV 支持主题名称、四项特点、可选视频，拒绝长简介与旧模板', () => {
  const csv = load('admin/src/utils/csv.ts')
  const sample = 'exhibitId,name,themeId,summary,bodyLength,diet,lifespan,habitat,protectionLevel,videoUrl\na,儒艮,儒艮主题展,简介,3m,海草,70年,海草床,国家一级保护动物,'
  const [row] = csv.parseAndValidate(sample, new Set())
  assert.equal(row.errors.length, 0)
  assert.equal(row.data.themeId, 'dugong')
  assert.equal(row.data.bodyLength, '3m')
  assert.equal(row.data.videoUrl, '')
  assert.equal(csv.parseAndValidate(sample.replace('简介', '字'.repeat(31)), new Set())[0].errors.some(e => e.includes('30 字')), true)
  assert.equal(csv.parseAndValidate(sample.replace('儒艮主题展', '未知主题'), new Set())[0].errors.length, 1)
  assert.throws(() => csv.parseAndValidate('exhibitId,name\na,A', new Set()), /themeId/)
  assert.equal(csv.parseAndValidate(csv.buildTemplateCsv(), new Set())[0].errors.length, 0)
})

test('旧单图与生态档案兼容，媒体地址失败不会阻断文字阅读', async () => {
  let doc = { exhibitId: 'old', name: '旧展品', text: '仍可阅读', image: 'cloud://broken', facts: [{ label: '成年体长', value: '3 m' }] }
  const service = load('miniprogram/services/exhibit.ts', {
    console: { warn() {} },
    wx: { cloud: { callFunction: async () => ({ result: { exhibit: doc } }), getTempFileURL: async () => { throw new Error('offline') } } },
  })
  let exhibit = await service.getExhibitById('old')
  assert.equal(exhibit.text, '仍可阅读')
  assert.equal(exhibit.bodyLength, '3 m')
  assert.equal(exhibit.images.length, 1)
  assert.equal(exhibit.facts[1].value, '暂未录入')
  doc = { ...doc, images: [], bodyLength: '' }
  exhibit = await service.getExhibitById('old')
  assert.equal(exhibit.images.length, 0)
  assert.equal(exhibit.bodyLength, '')
})

test('云端仍为旧版接口时，主题页提示部署问题而非网络问题', async () => {
  const service = load('miniprogram/services/exhibit.ts', {
    wx: { cloud: { callFunction: async () => ({ result: { list: [] } }) } },
  })
  const { describeCloudError } = load('miniprogram/utils/cloudError.ts')
  try {
    await service.getThemes()
    assert.fail('旧云函数响应应被识别')
  } catch (error) {
    const hint = describeCloudError(error)
    assert.match(hint.message, /上传并部署 getExhibits/)
    assert.doesNotMatch(hint.message, /检查网络/)
    assert.match(hint.detail, /themes\.json/)
  }
})
