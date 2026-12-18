const themes = require('./themes.json')
const UNASSIGNED = '__unassigned__'

// 只兼容名称完全匹配的旧主题；生物类别不能可靠推断所属展区。
function themeIdOf(exhibit) {
  const explicit = themes.find(theme => theme.id === exhibit.themeId)
  if (explicit) return explicit.id
  if (exhibit.themeId) return ''
  const legacy = themes.find(theme => theme.name === exhibit.category)
  return legacy ? legacy.id : ''
}

function normalize(exhibit) {
  const themeId = themeIdOf(exhibit)
  return { ...exhibit, themeId, themeName: themes.find(t => t.id === themeId)?.name || '' }
}

function sortExhibits(list) {
  return list.sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0)
    || String(a.exhibitId).localeCompare(String(b.exhibitId)))
}

// 管理后台的媒体引用检查依赖完整列表，不能静默截断为 100 / 1000 条。
async function readAll(collection) {
  const list = []
  const batchSize = 100
  for (let offset = 0; ; offset += batchSize) {
    const { data } = await collection.orderBy('_id', 'asc').skip(offset).limit(batchSize).get()
    list.push(...data)
    if (data.length < batchSize) return list
  }
}

function createHandler(db) {
  return async (event = {}) => {
    const collection = db.collection('exhibits')
    if (Object.prototype.hasOwnProperty.call(event, 'exhibitId')) {
      if (typeof event.exhibitId !== 'string' || !event.exhibitId.trim()) return { exhibit: null }
      const { data } = await collection.where({ exhibitId: event.exhibitId.trim() }).limit(1).get()
      return { exhibit: data.length ? normalize(data[0]) : null }
    }
    if (event.themeId && event.themeId !== UNASSIGNED && !themes.some(t => t.id === event.themeId)) {
      throw new Error('未知的主题编号')
    }
    const list = sortExhibits((await readAll(collection)).map(normalize))
    if (event.action === 'themes') {
      return {
        themes: themes.map(theme => ({ ...theme, count: list.filter(e => e.themeId === theme.id).length })),
        unassignedCount: list.filter(e => !e.themeId).length,
        total: list.length,
      }
    }
    return {
      list: event.themeId
        ? list.filter(e => event.themeId === UNASSIGNED ? !e.themeId : e.themeId === event.themeId)
        : list,
    }
  }
}

module.exports = { createHandler, themeIdOf, themes, UNASSIGNED }
