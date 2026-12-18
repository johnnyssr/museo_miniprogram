/** 原生播放器需要编码后的 URL；保留现有 %xx，避免破坏已编码路径及签名参数。 */
export function encodeVideoUrl(url: string): string {
  return encodeURI(url).replace(/%25([0-9a-f]{2})/gi, '%$1')
}

/** 点击播放时获取地址；保留原始 fileID，失败后可通过云 SDK 下载到本机播放。 */
export async function prepareVideoSource(source: string, local = false): Promise<string> {
  const value = source.trim()
  if (!value) throw new Error('未配置视频地址')
  if (!value.startsWith('cloud://')) {
    if (!/^https:\/\//i.test(value)) throw new Error('视频外链必须使用 HTTPS 视频文件直链')
    return encodeVideoUrl(value)
  }
  if (!local) {
    try {
      const { fileList } = await wx.cloud.getTempFileURL({ fileList: [value] })
      const file = fileList.find(item => item.fileID === value)
      if (file?.tempFileURL && /^https:\/\//i.test(file.tempFileURL)) return encodeVideoUrl(file.tempFileURL)
    } catch (error) {
      console.warn('[video] 获取播放地址失败，尝试云文件下载', error)
    }
  }
  const result = await wx.cloud.downloadFile({ fileID: value })
  if (!result.tempFilePath) throw new Error('视频下载未返回本地文件，请检查云存储文件及读取权限')
  return result.tempFilePath
}

export function videoErrorDetail(error: unknown): string {
  if (typeof error === 'string') return error
  if (!error || typeof error !== 'object') return '播放器未返回错误详情'
  const detail = error as { errMsg?: string; message?: string; errCode?: number; code?: number }
  const code = detail.errCode ?? detail.code
  return [code === undefined ? '' : `错误码 ${code}`, detail.errMsg || detail.message || '播放器未返回错误详情'].filter(Boolean).join('：')
}

export function videoErrorHint(detail: string, local: boolean): string {
  if (/domain|域名/i.test(detail)) return '视频域名校验失败，请检查小程序服务器域名配置。'
  if (/permission|denied|forbidden|403|权限/i.test(detail)) return '视频访问被拒绝，请检查云存储读取权限或外链有效期。'
  if (/not.?found|404|不存在/i.test(detail)) return '视频文件不存在，请在后台重新选择视频。'
  if (local || /decode|codec|format|格式|解码/i.test(detail)) return '视频可能不兼容当前手机，请尝试上传 H.264 视频、AAC 音频编码的 MP4 文件。'
  return '视频加载失败，请检查网络后重试。'
}
