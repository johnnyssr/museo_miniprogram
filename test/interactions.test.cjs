const test = require('node:test')
const assert = require('node:assert/strict')
const load = require('./load-typescript.cjs')

test('扫码兼容普通标签、scene 和链接，损坏编码不会导致崩溃', () => {
  const { parseExhibitId } = load('miniprogram/utils/scan-parser.ts')
  for (const raw of ['EX-01', '请使用小程序扫码\n展品编号：EX-01', 'pages/exhibit/exhibit?scene=EX-01', 'https://example.test/?id=EX-01', 'pages/exhibit/exhibit?scene=EX%2D01']) assert.equal(parseExhibitId(raw), 'EX-01')
  for (const raw of ['', 'https://example.test/', 'unrelated text', '%E0%A4%A', 'pages/exhibit/exhibit?scene=%ZZ']) assert.equal(parseExhibitId(raw), '')
  assert.equal(parseExhibitId('pages/exhibit/exhibit?scene=EX%2F01%26v'), 'EX/01&v')
})

test('视频准备期间离页或切换音频，不会在异步回调后自动播放', async () => {
  let definition, finishNetwork
  const wx = { getNetworkType: () => new Promise(resolve => { finishNetwork = resolve }), showToast() {}, createVideoContext: () => ({ pause() {} }) }
  load('miniprogram/pages/exhibit/exhibit.ts', { wx, Component: options => { definition = options } })
  let narrationPauses = 0
  const page = { data: { ...definition.data, exhibit: { videoUrl: 'https://example.test/video.mp4' } }, setData(patch) { Object.assign(this.data, patch) }, selectComponent: () => ({ pause: () => { narrationPauses++ } }) }
  Object.assign(page, definition.methods)
  const pending = page.requestVideo()
  page.onHide()
  finishNetwork({ networkType: 'wifi' })
  await pending
  assert.equal(page.data.videoOpen, false)
  assert.equal(page.data.videoPending, false)
  page.setData({ videoActive: true })
  const next = page.requestVideo()
  finishNetwork({ networkType: 'wifi' })
  await next
  assert.equal(page.data.videoOpen, true)
  assert.ok(narrationPauses > 0)
})

test('收藏可重进恢复和取消；存储失败向界面报告，不假装成功', () => {
  const storage = {}
  const wx = { getStorageSync: key => storage[key], setStorageSync: (key, value) => { storage[key] = value } }
  const favorites = load('miniprogram/utils/favorites.ts', { wx })
  assert.equal(favorites.toggleFavorite('a'), true)
  assert.equal(load('miniprogram/utils/favorites.ts', { wx }).getFavorites().includes('a'), true)
  assert.equal(favorites.toggleFavorite('a'), false)
  wx.setStorageSync = () => { throw new Error('full') }
  assert.throws(() => favorites.toggleFavorite('b'), /full/)
  assert.equal(favorites.getFavorites().length, 0)
})

test('音频取消加载、后台暂停、倍速和拖动进度，错误后可重新创建播放器', () => {
  let definition
  const contexts = []
  const wx = {
    showToast() {},
    createInnerAudioContext() {
      const events = {}
      const ctx = { duration: 100, currentTime: 0, playbackRate: 1, pauses: 0, destroyed: false,
        play() {}, pause() { this.pauses++; events.onPause?.() }, destroy() { this.destroyed = true }, seek(value) { this.currentTime = value }, events,
      }
      for (const event of ['onPlay', 'onPause', 'onCanplay', 'onTimeUpdate', 'onWaiting', 'onEnded', 'onError']) ctx[event] = callback => { events[event] = callback }
      contexts.push(ctx)
      return ctx
    },
  }
  load('miniprogram/components/audio-player/audio-player.ts', { wx, Component: options => { definition = options } })
  const component = { data: { ...definition.data, src: 'https://example.test/audio.mp3' }, setData(patch) { Object.assign(this.data, patch) }, triggerEvent() {} }
  Object.assign(component, definition.methods)
  component.togglePlay()
  component.pause()
  contexts[0].events.onPlay()
  assert.equal(component.data.playing, false)
  assert.ok(contexts[0].pauses >= 2)
  component.togglePlay()
  contexts[0].events.onPlay()
  component.changeSpeed()
  assert.equal(contexts[0].playbackRate, 1.25)
  contexts[0].events.onTimeUpdate()
  component.onSeek({ detail: { value: 50 } })
  assert.equal(contexts[0].currentTime, 50)
  definition.pageLifetimes.hide.call(component)
  assert.equal(component.data.playing, false)
  contexts[0].events.onError()
  assert.equal(contexts[0].destroyed, true)
  component.togglePlay()
  assert.equal(contexts.length, 2)
  definition.lifetimes.detached.call(component)
  assert.equal(contexts[1].destroyed, true)
})
