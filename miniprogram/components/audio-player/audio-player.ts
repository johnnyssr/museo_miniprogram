const contexts = new WeakMap<object, WechatMiniprogram.InnerAudioContext>()

function fmtTime(seconds: number): string {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map(value => String(value).padStart(2, '0')).join(':')
}

Component({
  properties: {
    src: { type: String, value: '' },
    title: { type: String, value: '' },
  },
  data: {
    playing: false,
    loading: false,
    duration: 0,
    progress: 0,
    durationFmt: '00:00',
    currentFmt: '00:00',
    speed: 1,
    speedLabel: '1.0x',
    seeking: false,
  },
  observers: {
    src() {
      this.releaseAudio()
      this.setData({ playing: false, loading: false, duration: 0, progress: 0, durationFmt: '00:00', currentFmt: '00:00', seeking: false })
    },
  },
  lifetimes: {
    detached() {
      this.releaseAudio()
    },
  },
  pageLifetimes: {
    hide() {
      this.pause()
    },
  },
  methods: {
    releaseAudio() {
      const ctx = contexts.get(this)
      contexts.delete(this)
      ctx?.destroy()
    },

    ensureAudio() {
      const existing = contexts.get(this)
      if (existing) return existing
      const ctx = wx.createInnerAudioContext()
      contexts.set(this, ctx)
      ctx.onPlay(() => {
        if (contexts.get(this) !== ctx) return
        if (!this.data.playing && !this.data.loading) {
          ctx.pause()
          return
        }
        this.setData({ playing: true, loading: false })
      })
      ctx.onPause(() => {
        if (contexts.get(this) === ctx) this.setData({ playing: false, loading: false })
      })
      ctx.onCanplay(() => this.syncTime(ctx))
      ctx.onTimeUpdate(() => this.syncTime(ctx))
      ctx.onWaiting(() => {
        if (contexts.get(this) === ctx && this.data.playing) this.setData({ loading: true })
      })
      ctx.onEnded(() => {
        if (contexts.get(this) === ctx) {
          this.setData({ playing: false, loading: false, progress: 0, currentFmt: '00:00' })
        }
      })
      ctx.onError(() => {
        if (contexts.get(this) !== ctx) return
        this.releaseAudio()
        this.setData({ playing: false, loading: false, duration: 0, durationFmt: '00:00', progress: 0, currentFmt: '00:00', seeking: false })
        wx.showToast({ title: '语音加载失败，点按重试', icon: 'none' })
      })
      ctx.src = this.data.src
      try { ctx.playbackRate = this.data.speed }
      catch { this.setData({ speed: 1, speedLabel: '1.0x' }) }
      return ctx
    },

    syncTime(ctx: WechatMiniprogram.InnerAudioContext) {
      if (contexts.get(this) !== ctx || this.data.seeking) return
      const duration = Number.isFinite(ctx.duration) && ctx.duration > 0 ? ctx.duration : this.data.duration
      const time = ctx.currentTime || 0
      this.setData({
        duration,
        durationFmt: fmtTime(duration),
        currentFmt: fmtTime(time),
        progress: duration ? Math.round(time / duration * 100) : 0,
        loading: this.data.playing ? false : this.data.loading,
      })
    },

    pause() {
      if (!this.data.playing && !this.data.loading) return
      this.setData({ playing: false, loading: false })
      contexts.get(this)?.pause()
    },

    togglePlay() {
      if (!this.data.src) return
      if (this.data.playing || this.data.loading) {
        this.pause()
        return
      }
      this.triggerEvent('playrequest')
      try {
        const ctx = this.ensureAudio()
        this.setData({ loading: true })
        ctx.play()
      } catch {
        this.releaseAudio()
        this.setData({ loading: false, playing: false })
        wx.showToast({ title: '暂时无法播放，点按重试', icon: 'none' })
      }
    },

    seek(time: number) {
      const ctx = contexts.get(this)
      const duration = this.data.duration
      if (!ctx || !duration) return
      const target = Math.max(0, Math.min(time, duration))
      ctx.seek(target)
      this.setData({ currentFmt: fmtTime(target), progress: Math.round(target / duration * 100) })
    },

    onSeek(e: WechatMiniprogram.SliderChange) {
      this.setData({ seeking: false })
      this.seek(e.detail.value / 100 * this.data.duration)
    },

    onSeeking() { this.setData({ seeking: true }) },

    changeSpeed() {
      const speeds = [1, 1.25, 1.5]
      const speed = speeds[(speeds.indexOf(this.data.speed) + 1) % speeds.length]
      try {
        const ctx = contexts.get(this)
        if (ctx) ctx.playbackRate = speed
        this.setData({ speed, speedLabel: (speed === 1 ? speed.toFixed(1) : String(speed)) + 'x' })
      } catch { wx.showToast({ title: '当前设备暂不支持倍速', icon: 'none' }) }
    },

    step(e: WechatMiniprogram.TouchEvent) {
      const ctx = contexts.get(this)
      if (ctx) this.seek(ctx.currentTime + Number(e.currentTarget.dataset.sec))
    },
  },
})
