const KEY = 'favorite_exhibits'

export function getFavorites(): string[] {
  try {
    const value = wx.getStorageSync(KEY)
    return Array.isArray(value) ? value.filter(id => typeof id === 'string') : []
  } catch { return [] }
}

export function toggleFavorite(id: string): boolean {
  const current = getFavorites()
  const removing = current.includes(id)
  // 写入失败向调用者抛出，避免界面显示已收藏而实际未保存。
  wx.setStorageSync(KEY, removing ? current.filter(value => value !== id) : [...current, id])
  return !removing
}
