import { getExhibitById } from '../services/exhibit'
import { navigate } from './navigation'
import { parseExhibitId } from './scan-parser'
export { parseExhibitId } from './scan-parser'

let scanning = false

export async function scanToExhibit(): Promise<void> {
  if (scanning) return
  scanning = true
  let loading = false
  try {
    let raw = ''
    if (wx.getSystemInfoSync().platform === 'devtools') {
      const result = await wx.showModal({ title: '模拟扫码', content: '', editable: true, placeholderText: '输入展品编号或二维码内容', confirmText: '查看展品' })
      if (!result.confirm) return
      raw = result.content || ''
    } else {
      // 默认类型包含 barCode、qrCode、wxCode；只指定 qrCode 会排除小程序码。
      // 使用默认值也兼容尚未声明 wxCode 的旧版微信 API 类型定义。
      const result = await wx.scanCode({})
      raw = result.path || result.result || ''
    }
    const id = parseExhibitId(raw)
    if (!id) { wx.showToast({ title: '请扫描展馆内的展品二维码', icon: 'none' }); return }
    wx.showLoading({ title: '正在识别', mask: true })
    loading = true
    const exhibit = await getExhibitById(id, false)
    wx.hideLoading()
    loading = false
    if (!exhibit) { wx.showToast({ title: '未找到该展品，请确认编号', icon: 'none' }); return }
    const pages = getCurrentPages()
    navigate('/pages/exhibit/exhibit?id=' + encodeURIComponent(id), pages[pages.length - 1]?.route === 'pages/exhibit/exhibit')
  } catch (error) {
    if (loading) { wx.hideLoading(); loading = false }
    const message = (error as { errMsg?: string }).errMsg || ''
    if (/cancel/i.test(message)) return
    if (/auth deny|permission|authorize/i.test(message)) {
      const result = await wx.showModal({ title: '需要相机权限', content: '请在设置中允许使用相机后重新扫码。', confirmText: '去设置' })
      if (result.confirm) wx.openSetting({})
    } else wx.showToast({ title: '识别失败，请检查网络后重试', icon: 'none' })
  } finally {
    if (loading) wx.hideLoading()
    scanning = false
  }
}
