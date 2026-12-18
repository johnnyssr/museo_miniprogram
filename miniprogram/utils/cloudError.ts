/** 把部署、环境与网络问题分开提示，完整错误仍保留用于排查。 */
export function describeCloudError(error: unknown): { message: string; detail: string } {
  const value = error as { message?: string; errMsg?: string; errCode?: string | number } | null
  const detail = typeof error === 'string' ? error : value?.errMsg || value?.message || '未返回具体错误信息'
  let message = '主题服务暂时不可用，请重试或查看云函数日志。'
  if (/新版 getExhibits|主题接口尚未更新/.test(detail)) {
    message = '云端主题接口尚未更新，请上传并部署 getExhibits 云函数。'
  } else if (/function.*not.?found|function.*not.?exist|FUNCTION_NOT_FOUND|云函数不存在/i.test(detail)) {
    message = '当前云环境中找不到 getExhibits，请先部署该云函数。'
  } else if (/Cannot find module|module.*not.?found/i.test(detail)) {
    message = '云函数文件或依赖不完整，请重新上传整个 getExhibits 文件夹并选择“云端安装依赖”。'
  } else if (/env.*not.?found|env.*not.?exist|INVALID_ENV|环境不存在/i.test(detail)) {
    message = '云环境配置不正确，请核对 app.ts 中的环境 ID。'
  } else if (/collection.*not.?exist|collection.*not.?found|集合不存在/i.test(detail)) {
    message = '云数据库中找不到展品集合，请检查 exhibits 集合是否已创建。'
  } else if (/permission|access.?denied|unauthorized|无权限|权限不足/i.test(detail)) {
    message = '云服务访问被拒绝，请检查当前小程序与云环境的关联及权限。'
  } else if (/network|timeout|timed.?out|网络|超时/i.test(detail)) {
    message = '网络连接失败或请求超时，请检查网络后重试。'
  }
  return { message, detail: value?.errCode ? `[${value.errCode}] ${detail}` : detail }
}
