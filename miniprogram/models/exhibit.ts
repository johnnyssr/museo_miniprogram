export interface Exhibit {
  id: string          // 页面/二维码使用的业务编号（由 service 层从 DB 的 exhibitId 映射而来）
  name: string        // 展品名称
  summary?: string    // 简述（一句话概括），可选
  category?: string   // 旧分类，供历史内容兼容
  themeId: string
  themeName: string
  scientificName: string
  protectionLevel: string
  bodyLength: string
  diet: string
  lifespan: string
  habitat: string
  location: string
  facts: Array<{ label: string; value: string }>
  images: string[]    // 图集，兼容 cloud:// 或 https://；第一张为封面
  image: string       // 封面（= images[0]），向后兼容
  text: string        // 文字介绍
  audioUrl: string    // 语音地址，兼容 cloud:// 或 https://
  videoUrl: string    // 视频地址，兼容 cloud:// 或 https://
}
