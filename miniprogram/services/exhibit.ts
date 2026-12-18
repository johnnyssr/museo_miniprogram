import { Exhibit } from '../models/exhibit'
import { THEME_IMAGES } from '../data/reference-images'

// DB 文档结构：字段与 Exhibit 基本一致，但业务编号叫 exhibitId
interface ExhibitDoc {
  exhibitId: string
  name: string
  summary?: string
  category?: string
  themeId?: string
  themeName?: string
  scientificName?: string
  protectionLevel?: string
  bodyLength?: string
  diet?: string
  lifespan?: string
  habitat?: string
  location?: string
  facts?: Array<{ label: string; value: string }>
  images?: string[]
  image?: string
  text: string
  audioUrl: string
  videoUrl: string
}

/** 把 DB 文档映射为页面用的 Exhibit（exhibitId → id） */
function toExhibit(doc: ExhibitDoc): Exhibit {
  // 归一化图集：优先 images，回退旧的单 image；过滤空值。旧数据零迁移即可显示。
  const raw = Array.isArray(doc.images) ? doc.images : doc.image ? [doc.image] : []
  const images = raw.map((u) => (u || '').trim()).filter(Boolean)
  const facts = Array.isArray(doc.facts) ? doc.facts.filter(f => f && f.label && f.value) : []
  const legacy = (labels: string[]) => facts.find(f => labels.includes(f.label))?.value || ''
  const bodyLength = doc.bodyLength ?? legacy(['体长', '成年体长'])
  const diet = doc.diet ?? legacy(['食性', '主要食性'])
  const lifespan = doc.lifespan ?? legacy(['寿命', '游动寿命'])
  const habitat = doc.habitat ?? legacy(['栖息地', '栖息环境'])
  return {
    id: doc.exhibitId,
    name: doc.name,
    summary: doc.summary,
    category: doc.category,
    themeId: doc.themeId || '',
    themeName: doc.themeName || '',
    scientificName: doc.scientificName || '',
    protectionLevel: doc.protectionLevel || '',
    bodyLength, diet, lifespan, habitat,
    location: doc.location || '',
    facts: [
      { label: '体长', value: bodyLength || '暂未录入' },
      { label: '食性', value: diet || '暂未录入' },
      { label: '寿命', value: lifespan || '暂未录入' },
      { label: '栖息地', value: habitat || '暂未录入' },
    ],
    images,
    image: images[0] || '',
    text: doc.text || '',
    audioUrl: doc.audioUrl || '',
    videoUrl: (doc.videoUrl || '').trim(),
  }
}

/**
 * 批量把 cloud:// fileID 换成可直接渲染的临时 https URL；非 cloud:// 原样保留。
 * <image>/<video>/音频 直接吃 cloud:// 不稳定，统一在此转换。getTempFileURL 单次上限 50。
 */
async function resolveCloudUrls(urls: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(urls.filter((u) => u && u.startsWith('cloud://')))]
  const map = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 50) {
    try {
      const res = await wx.cloud.getTempFileURL({ fileList: ids.slice(i, i + 50) })
      for (const f of res.fileList) {
        if (f.tempFileURL) map.set(f.fileID, f.tempFileURL)
        else console.warn('[exhibit] getTempFileURL 失败', f.fileID, f.status)
      }
    } catch (error) { console.warn('[exhibit] 媒体地址转换失败，保留图文内容', error) }
  }
  return map
}

const resolve = (u: string, map: Map<string, string>): string => map.get(u) || u

/** 图集和音频换成临时 URL；视频保留原始地址，在点击播放时解析，便于刷新及下载重试。 */
async function resolveExhibitMedia(e: Exhibit): Promise<Exhibit> {
  const map = await resolveCloudUrls([...e.images, e.audioUrl])
  e.images = e.images.map((u) => resolve(u, map))
  e.image = e.images[0] || ''
  e.audioUrl = resolve(e.audioUrl, map)
  return e
}

/** 按业务编号查询单个展品，找不到返回 undefined */
export async function getExhibitById(id: string, withMedia = true): Promise<Exhibit | undefined> {
  if (!id.trim()) return undefined
  const res = await wx.cloud.callFunction({
    name: 'getExhibits',
    data: { exhibitId: id },
  })
  const doc = (res.result as { exhibit: ExhibitDoc | null }).exhibit
  return doc ? (withMedia ? resolveExhibitMedia(toExhibit(doc)) : toExhibit(doc)) : undefined
}

/** 返回全部展品 */
export async function getAllExhibits(themeId = ''): Promise<Exhibit[]> {
  const res = await wx.cloud.callFunction({
    name: 'getExhibits',
    data: themeId ? { themeId } : {},
  })
  const docs = (res.result as { list: ExhibitDoc[] }).list
  if (!Array.isArray(docs)) throw new Error('展品接口异常')
  const list = docs.map(toExhibit)
  // 列表页只需封面缩略图；把各展品的图集统一批量转临时 URL
  const map = await resolveCloudUrls(list.flatMap((e) => e.images))
  for (const e of list) {
    e.images = e.images.map((u) => resolve(u, map))
    e.image = e.images[0] || ''
  }
  return list
}

export interface Theme {
  id: string
  name: string
  englishName: string
  subtitle: string
  description: string
  image: string
  cover?: string
  count: number
}

export async function getThemes(): Promise<{ themes: Theme[]; total: number; unassignedCount: number }> {
  const res = await wx.cloud.callFunction({ name: 'getExhibits', data: { action: 'themes' } })
  const catalog = res.result as { themes: Theme[]; total: number; unassignedCount: number } | undefined
  if (!catalog || !Array.isArray(catalog.themes)) {
    throw new Error('主题接口尚未更新：getExhibits 未返回 themes。请在 app.ts 对应的云环境中上传并部署整个 getExhibits 文件夹（包括 index.js、catalog.js、themes.json），选择“云端安装依赖”。')
  }
  return { ...catalog, themes: catalog.themes.map(theme => ({ ...theme, ...THEME_IMAGES[theme.id] })) }
}
