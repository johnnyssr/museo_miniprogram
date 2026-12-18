import { getThemes, Theme } from '../../services/exhibit'
import { navigate } from '../../utils/navigation'
import { describeCloudError } from '../../utils/cloudError'

Component({
  data: { themes: [] as Theme[], loading: true, failed: false, total: 0, errorMessage: '', errorDetail: '' },
  methods: {
    onLoad() { return this.load() },
    onPullDownRefresh() { return this.load() },
    async load() {
      this.setData({ loading: true, failed: false, errorMessage: '', errorDetail: '' })
      try {
        const { themes, total } = await getThemes()
        this.setData({ themes, total })
      } catch (error) {
        console.error('[themes] 加载主题失败', error)
        const { message, detail } = describeCloudError(error)
        this.setData({ failed: true, errorMessage: message, errorDetail: detail })
      }
      finally { this.setData({ loading: false }); wx.stopPullDownRefresh() }
    },
    copyError() {
      wx.setClipboardData({ data: this.data.errorDetail })
    },
    openTheme(e: WechatMiniprogram.TouchEvent) {
      navigate('/pages/list/list?theme=' + encodeURIComponent(e.currentTarget.dataset.id))
    },
    openAll() { navigate('/pages/list/list') },
    openFavorites() { navigate('/pages/list/list?favorites=1') },
    onShareAppMessage() { return { title: '七大主题展区 · 探索海洋生命', path: '/pages/themes/themes' } },
    onShareTimeline() { return { title: '七大主题展区 · 探索海洋生命' } },
  },
})
