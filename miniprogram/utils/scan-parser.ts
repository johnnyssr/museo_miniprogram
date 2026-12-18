export function safeDecode(value: string): string {
  try { return decodeURIComponent(value) } catch { return '' }
}

// 兼容普通文本标签、旧纯编号、小程序 path / scene 和带 id 的链接。
export function parseExhibitId(raw: string, depth = 0): string {
  if (depth > 3) return ''
  const value = (raw || '').trim()
  const label = value.match(/展品编号[:：]\s*([^\s]+)/)
  if (label) return parseExhibitId(label[1], depth + 1)
  const query = value.match(/[?&](?:id|exhibitId|scene)=([^&#]+)/)
  if (query) return parseExhibitId(safeDecode(query[1]), depth + 1)
  if (value.includes('%')) return parseExhibitId(safeDecode(value), depth + 1)
  if (/^(?:https?:\/\/|pages\/)/i.test(value)) return ''
  return /^[A-Za-z0-9!#$&'()*+,/:;=?@._~-]{1,128}$/.test(value) ? value : ''
}
