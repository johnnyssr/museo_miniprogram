import Papa from 'papaparse'
import type { Exhibit } from '../types/exhibit'
import { THEMES, validTheme } from '../constants/themes'

export const CSV_HEADERS = ['exhibitId', 'name', 'themeId', 'summary', 'bodyLength', 'diet', 'lifespan', 'habitat', 'protectionLevel', 'text', 'image', 'audioUrl', 'videoUrl', 'scientificName', 'location', 'sortOrder'] as const

export interface ParsedRow {
  data: Partial<Exhibit>
  rowIndex: number
  errors: string[]   // 校验错误，空数组=合法
}

/** 生成模板 CSV 文本（含表头 + 一行示例） */
export function buildTemplateCsv(): string {
  const example = ['exhibit-001', '示例展品', 'dugong', '30 字以内的展品简介', '待填写', '待填写', '待填写', '待填写', '待填写', '这里填详细文字介绍', 'https://…/1.png|https://…/2.png', 'cloud://…/audio.mp3', '', '', '', '0']
  return Papa.unparse([CSV_HEADERS as unknown as string[], example])
}

/**
 * 解析并校验 CSV 文本。
 * @param text CSV 内容
 * @param existingIds 库中已存在的 exhibitId 集合（用于查重）
 */
export function parseAndValidate(text: string, existingIds: Set<string>): ParsedRow[] {
  const parsed = Papa.parse<Record<string, string>>(text.trim(), { header: true, skipEmptyLines: true })
  if (!parsed.meta.fields?.includes('themeId')) throw new Error('CSV 缺少 themeId 主题列，请下载最新模板')
  const seen = new Set<string>()
  return parsed.data.map((raw, i) => {
    // 图片列支持一格多张，用「|」分隔
    const images = (raw.image || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
    const data: Partial<Exhibit> = {
      exhibitId: (raw.exhibitId || '').trim(),
      name: (raw.name || '').trim(),
      themeId: THEMES.find(t => t.id === raw.themeId?.trim() || t.name === raw.themeId?.trim())?.id || '',
      scientificName: (raw.scientificName || '').trim(),
      protectionLevel: (raw.protectionLevel || '').trim(),
      bodyLength: (raw.bodyLength || '').trim(),
      diet: (raw.diet || '').trim(),
      lifespan: (raw.lifespan || '').trim(),
      habitat: (raw.habitat || '').trim(),
      location: (raw.location || '').trim(),
      sortOrder: Number(raw.sortOrder || 0),
      summary: (raw.summary || '').trim(),
      text: (raw.text || '').trim(),
      images,
      audioUrl: (raw.audioUrl || '').trim(),
      videoUrl: (raw.videoUrl || '').trim(),
    }
    const errors: string[] = []
    if (!validTheme(data.themeId)) errors.push('主题无效，请填写主题 ID 或完整中文名称')
    if (Array.from(data.summary || '').length > 30) errors.push('文字简介最多 30 字')
    if (!Number.isInteger(data.sortOrder) || Number(data.sortOrder) < 0) errors.push('排序值须为非负整数')
    if (parsed.errors.some(e => e.row === i)) errors.push('CSV 格式错误，请检查列数或引号')
    if (!data.exhibitId) errors.push('缺少编号 exhibitId')
    if (!data.name) errors.push('缺少名称 name')
    if (data.exhibitId && existingIds.has(data.exhibitId)) errors.push('编号已存在于库中')
    if (data.exhibitId && seen.has(data.exhibitId)) errors.push('文件内编号重复')
    if (data.exhibitId) seen.add(data.exhibitId)
    return { data, rowIndex: i + 2, errors } // +2: 表头占第1行，数据从第2行起
  })
}
