import { getExhibitById } from '../../services/exhibit'
import { Exhibit } from '../../models/exhibit'
import { markVisited } from '../../utils/visitHistory'
import { getFavorites, toggleFavorite } from '../../utils/favorites'
import { scanToExhibit } from '../../utils/scan'
import { parseExhibitId, safeDecode } from '../../utils/scan-parser'
import { navigate } from '../../utils/navigation'
import { prepareVideoSource, videoErrorDetail, videoErrorHint } from '../../services/video'

const FONT_SIZES = [26, 30, 36]
const FOLD_LEN = 240

Component({
  data: {
    id: '', exhibit: null as Exhibit | null, loading: true,
    notFound: false, loadFailed: false, favorite: false,
    imageIndex: 0, failedImages: {} as Record<number, boolean>,
    textLong: false, textShort: '', textExpanded: false, fontSize: 30,
    videoOpen: false, videoFailed: false, videoPending: false, videoRequest: 0,
    videoSrc: '', videoUseLocal: false, videoError: '', videoErrorMessage: '', videoActive: true, videoRecoveryAllowed: false,
  },
  methods: {
    onLoad(query: Record<string, string>) {
      const id = (query.id || parseExhibitId(safeDecode(query.scene || ''))).trim()
      let fontSize = 30
      try { const saved = wx.getStorageSync('exhibit_font_size'); if (FONT_SIZES.includes(saved)) fontSize = saved } catch { /* 使用默认字号 */ }
      this.setData({ id, fontSize })
      return this.loadExhibit()
    },
    onShow() { this.setData({ favorite: getFavorites().includes(this.data.id), videoActive: true }) },
    async loadExhibit() {
      this.setData({ loading: true, loadFailed: false, notFound: false })
      try {
        const exhibit = await getExhibitById(this.data.id)
        if (!exhibit) { this.setData({ notFound: true, exhibit: null }); return }
        const body = exhibit.text.trim()
        this.setData({ exhibit: { ...exhibit, text: body }, textLong: body.length > FOLD_LEN, textShort: body.slice(0, FOLD_LEN) + '…', favorite: getFavorites().includes(exhibit.id) })
        markVisited(exhibit.id)
        wx.showShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] })
      } catch { this.setData({ loadFailed: true }) }
      finally { this.setData({ loading: false }) }
    },
    onImageChange(e: WechatMiniprogram.SwiperChange) { this.setData({ imageIndex: e.detail.current }) },
    onImageError(e: WechatMiniprogram.CustomEvent) { this.setData({ [`failedImages.${e.currentTarget.dataset.index}`]: true }) },
    onPreviewImage(e: WechatMiniprogram.TouchEvent) {
      const images = this.data.exhibit?.images || []
      const urls = images.filter((_url, index) => !this.data.failedImages[index])
      const current = e.currentTarget.dataset.src || images[this.data.imageIndex]
      if (urls.length) wx.previewImage({ current: urls.includes(current) ? current : urls[0], urls })
    },
    toggleText() { this.setData({ textExpanded: !this.data.textExpanded }) },
    chooseFont() {
      wx.showActionSheet({
        itemList: ['小', '标准', '大'].map((label, i) => label + (FONT_SIZES[i] === this.data.fontSize ? '（当前）' : '')),
        success: ({ tapIndex }) => {
          const fontSize = FONT_SIZES[tapIndex]
          this.setData({ fontSize })
          try { wx.setStorageSync('exhibit_font_size', fontSize) } catch { /* 本次阅读仍可调整 */ }
        },
      })
    },
    onFavorite() {
      try {
        const favorite = toggleFavorite(this.data.id)
        this.setData({ favorite })
        wx.showToast({ title: favorite ? '已收藏' : '已取消收藏', icon: 'none' })
      } catch { wx.showToast({ title: '收藏保存失败，请重试', icon: 'none' }) }
    },
    cancelVideoRequest() {
      if (this.data.videoPending) this.setData({ videoRequest: this.data.videoRequest + 1, videoPending: false })
    },
    async requestVideo() {
      if (!this.data.videoActive || this.data.videoPending || this.data.videoOpen) return
      const request = this.data.videoRequest + 1
      this.setData({ videoRequest: request, videoPending: true })
      try {
        const network = await wx.getNetworkType()
        if (request !== this.data.videoRequest) return
        if (network.networkType === 'none') { wx.showToast({ title: '暂无网络，请联网后重试', icon: 'none' }); return }
        if (network.networkType !== 'wifi') {
          const { confirm } = await wx.showModal({ title: '使用移动网络播放？', content: '当前未连接 Wi-Fi，观看视频可能消耗移动流量。', confirmText: '继续播放' })
          if (!confirm || request !== this.data.videoRequest) return
        }
        this.pauseNarration()
        this.setData({ videoRecoveryAllowed: true })
        await this.openPreparedVideo(request, this.data.videoUseLocal)
      } catch (error) {
        if (request === this.data.videoRequest) this.showVideoError(error, false)
      }
      finally { if (request === this.data.videoRequest) this.setData({ videoPending: false }) }
    },
    async openPreparedVideo(request: number, local: boolean) {
      const videoSrc = await prepareVideoSource(this.data.exhibit?.videoUrl || '', local)
      if (request !== this.data.videoRequest || !this.data.videoActive) return
      this.setData({ videoSrc, videoOpen: true, videoFailed: false, videoError: '', videoErrorMessage: '' })
    },
    pauseNarration() { this.selectComponent('#narration')?.pause() },
    onVideoPlay() {
      this.pauseNarration()
      console.info('[video] 开始播放', { id: this.data.id, mode: /^https?:\/\//i.test(this.data.videoSrc) ? '网络播放' : '本地文件' })
    },
    onAudioRequest() { this.setData({ videoRecoveryAllowed: false }); this.cancelVideoRequest(); this.pauseVideo() },
    pauseVideo() { if (this.data.videoOpen) wx.createVideoContext('exhibit-video', this).pause() },
    showVideoError(error: unknown, local: boolean) {
      const detail = videoErrorDetail(error)
      console.warn('[video] 播放失败', { id: this.data.id, local, detail })
      this.setData({ videoOpen: false, videoFailed: true, videoError: detail, videoErrorMessage: videoErrorHint(detail, local) })
    },
    async onVideoError(e: WechatMiniprogram.CustomEvent<{ errMsg?: string; errCode?: number }>) {
      if (!this.data.videoActive || !this.data.videoOpen) return
      const local = !!this.data.videoSrc && !/^https?:\/\//i.test(this.data.videoSrc)
      const cloudVideo = this.data.exhibit?.videoUrl.startsWith('cloud://')
      // 用户已在首次播放时确认网络使用；网络播放失败后自动走云下载，不再要求点第二次。
      // videoUseLocal 防止重复错误触发无限重试；离页/切换音频会使 request 失效。
      if (cloudVideo && !local && !this.data.videoUseLocal && this.data.videoRecoveryAllowed && /network|网络|domain|域名/i.test(videoErrorDetail(e.detail))) {
        console.warn('[video] 网络播放失败，自动下载', { id: this.data.id, url: this.data.videoSrc.split(/[?#]/)[0], detail: videoErrorDetail(e.detail) })
        const request = this.data.videoRequest + 1
        this.setData({ videoRequest: request, videoOpen: false, videoSrc: '', videoUseLocal: true, videoPending: true, videoFailed: false, videoError: '', videoErrorMessage: '' })
        try {
          await this.openPreparedVideo(request, true)
        } catch (error) {
          if (request === this.data.videoRequest) this.showVideoError(error, false)
        } finally {
          if (request === this.data.videoRequest) this.setData({ videoPending: false })
        }
        return
      }
      this.showVideoError(e.detail, local)
      if (cloudVideo) this.setData({ videoUseLocal: true })
    },
    copyVideoError() {
      wx.setClipboardData({ data: `展品：${this.data.id}\n视频：${this.data.exhibit?.videoUrl || ''}\n播放方式：${/^https?:\/\//i.test(this.data.videoSrc) ? '网络播放' : this.data.videoSrc ? '本地文件' : '准备视频'}\n错误：${this.data.videoError}` })
    },
    onHide() { this.setData({ videoActive: false }); this.cancelVideoRequest(); this.pauseVideo(); this.pauseNarration() },
    onUnload() { this.setData({ videoActive: false }); this.cancelVideoRequest(); this.pauseVideo(); this.pauseNarration() },
    goList() { navigate('/pages/list/list') },
    goTheme() { navigate('/pages/list/list?theme=' + encodeURIComponent(this.data.exhibit?.themeId || '')) },
    goHome() { wx.reLaunch({ url: '/pages/index/index' }) },
    onScan() { this.pauseNarration(); this.pauseVideo(); scanToExhibit() },
    onShareAppMessage() {
      const e = this.data.exhibit
      return { title: e ? e.name + ' · 海洋科普展馆' : '海洋科普展馆', imageUrl: e?.image || '', path: e ? '/pages/exhibit/exhibit?id=' + encodeURIComponent(e.id) : '/pages/index/index' }
    },
    onShareTimeline() {
      const e = this.data.exhibit
      return { title: e ? e.name + ' · 海洋科普展馆' : '海洋科普展馆', imageUrl: e?.image || '', query: e ? 'id=' + encodeURIComponent(e.id) : '' }
    },
  },
})
