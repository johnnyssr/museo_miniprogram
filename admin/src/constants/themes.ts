import catalog from '../../../cloudfunctions/getExhibits/themes.json'

// 与云函数共用同一份主题目录，持久化稳定 ID，展示使用中文名称。
export const THEMES = catalog
export const UNASSIGNED = '__unassigned__'
export const themeName = (id?: string) => THEMES.find(t => t.id === id)?.name || '待归类'
export const validTheme = (id: unknown) => THEMES.some(t => t.id === id)
