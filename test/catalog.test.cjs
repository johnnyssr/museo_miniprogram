const test = require('node:test')
const assert = require('node:assert/strict')
const { createHandler, themes } = require('../cloudfunctions/getExhibits/catalog')

function database(records) {
  return { collection() {
    let offset = 0, limit = 100, filter = {}
    const query = {
      orderBy() { return query },
      skip(value) { offset = value; return query },
      limit(value) { limit = value; return query },
      where(value) { filter = value; return query },
      async get() { return { data: records.filter(row => Object.entries(filter).every(([k, v]) => row[k] === v)).slice(offset, offset + limit) } },
    }
    return query
  } }
}

test('七大主题计数包含精确匹配的旧分类，生物类别与未知主题留待归类', async () => {
  const handler = createHandler(database([
    { exhibitId: 'a', themeId: 'dugong' },
    { exhibitId: 'b', category: '儒艮主题展' },
    { exhibitId: 'c', category: '哺乳类' },
    { exhibitId: 'd', themeId: 'deleted-theme' },
    { exhibitId: 'e', themeId: 'turtle', category: '儒艮主题展' },
  ]))
  const catalog = await handler({ action: 'themes' })
  assert.equal(catalog.themes.length, 7)
  assert.equal(catalog.themes.find(t => t.id === 'dugong').count, 2)
  assert.equal(catalog.total, 5)
  assert.equal(catalog.unassignedCount, 2)
  assert.equal((await handler({ themeId: 'dugong' })).list.map(e => e.exhibitId).join(), 'a,b')
  assert.equal((await handler({ themeId: '__unassigned__' })).list.length, 2)
  assert.equal((await handler({ exhibitId: 'e' })).exhibit.themeName, '海龟主题展')
  await assert.rejects(handler({ themeId: 'unknown' }), /未知/)
})

test('完整读取超过 1000 件展品，按展区排序值稳定排序', async () => {
  const records = Array.from({ length: 1205 }, (_, i) => ({ _id: String(i).padStart(5, '0'), exhibitId: 'e-' + i, themeId: themes[i % 7].id, sortOrder: i === 1204 ? -1 : 0 }))
  const list = (await createHandler(database(records))({})).list
  assert.equal(list.length, 1205)
  assert.equal(new Set(list.map(e => e.exhibitId)).size, 1205)
  assert.equal(list[0].exhibitId, 'e-1204')
})

test('空编号、查询对象和已删除展品返回未找到，不降级为全表查询', async () => {
  const handler = createHandler(database([{ exhibitId: 'a' }]))
  for (const exhibitId of ['', null, { $ne: '' }, 'deleted']) {
    assert.deepEqual(await handler({ exhibitId }), { exhibit: null })
  }
})
