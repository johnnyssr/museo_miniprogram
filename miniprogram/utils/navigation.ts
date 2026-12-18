let navigating = false

export function navigate(url: string, replace = false): void {
  if (navigating) return
  navigating = true
  const options = {
    url,
    fail: () => wx.showToast({ title: '暂时无法打开，请重试', icon: 'none' as const }),
    complete: () => { navigating = false },
  }
  if (replace || getCurrentPages().length >= 9) wx.redirectTo(options)
  else wx.navigateTo(options)
}
