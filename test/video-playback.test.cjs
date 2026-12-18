const test = require('node:test')
const assert = require('node:assert/strict')
const load = require('./load-typescript.cjs')

const fileID = 'cloud://test.bucket/exhibits/video/dolphin.mp4'

test('视频 URL 编码中文、空格，保留已编码字符及签名参数，重复处理结果一致', () => {
  const { encodeVideoUrl } = load('miniprogram/services/video.ts')
  const query = '?sign=a%2Fb%2Bc%3D&token=ABC+DEF&path=%2520&x=%e7%bb%bf'
  const input = `https://example.test/video/绿海龟 100%25.mp4${query}`
  const expected = `https://example.test/video/%E7%BB%BF%E6%B5%B7%E9%BE%9F%20100%25.mp4${query}`
  assert.equal(encodeVideoUrl(input), expected)
  assert.equal(encodeVideoUrl(expected), expected)
})

test('exhibit-009 的中文云视频地址交给播放器前编码，首次播放保持网络模式而非下载', async () => {
  const source = 'cloud://beibuwan-d8gx5w5nka63192ae.6265-beibuwan-d8gx5w5nka63192ae-1478022513/exhibits/video/1797486560985-绿海龟.mp4'
  const url = 'https://beibuwan-d8gx5w5nka63192ae.storage.tcloudbase.com/exhibits/video/1797486560985-绿海龟.mp4'
  let downloads = 0
  const { page } = videoPage({
    getTempFileURL: async ({ fileList }) => {
      assert.equal(fileList[0], source)
      return { fileList: [{ fileID: source, tempFileURL: url, status: 0, errMsg: 'ok' }] }
    },
    downloadFile: async () => { downloads++; return { tempFilePath: 'wxfile://video.mp4' } },
  })
  page.data.exhibit.videoUrl = source
  await page.requestVideo()
  assert.equal(page.data.videoSrc, url.replace('绿海龟', '%E7%BB%BF%E6%B5%B7%E9%BE%9F'))
  assert.equal(page.data.videoUseLocal, false)
  assert.equal(page.data.videoOpen, true)
  assert.equal(downloads, 0)
  const { prepareVideoSource } = load('miniprogram/services/video.ts')
  assert.equal(await prepareVideoSource(url), page.data.videoSrc)
})

test('展品保留视频 fileID，点击播放才刷新临时地址，重试可下载本机文件', async () => {
  let urls = 0, downloads = 0
  const wx = { cloud: {
    callFunction: async () => ({ result: { exhibit: { exhibitId: 'a', name: '海豚', videoUrl: fileID } } }),
    getTempFileURL: async ({ fileList }) => {
      assert.equal(fileList[0], fileID)
      urls++
      return { fileList: [{ fileID, tempFileURL: `https://example.test/video.mp4?token=${urls}` }] }
    },
    downloadFile: async options => {
      assert.equal(options.fileID, fileID)
      downloads++
      return { tempFilePath: 'wxfile://video.mp4' }
    },
  } }
  const exhibit = await load('miniprogram/services/exhibit.ts', { wx }).getExhibitById('a')
  assert.equal(exhibit.videoUrl, fileID)
  assert.equal(urls, 0)
  const { prepareVideoSource } = load('miniprogram/services/video.ts', { wx })
  assert.equal(await prepareVideoSource(exhibit.videoUrl), 'https://example.test/video.mp4?token=1')
  assert.equal(await prepareVideoSource(exhibit.videoUrl), 'https://example.test/video.mp4?token=2')
  assert.equal(await prepareVideoSource(exhibit.videoUrl, true), 'wxfile://video.mp4')
  assert.equal(downloads, 1)
})

test('临时地址失败不会把 cloud:// 交给播放器，改走云文件下载；下载失败保留具体原因', async () => {
  for (const fails of [false, true]) {
    const { prepareVideoSource } = load('miniprogram/services/video.ts', {
      console: { warn() {} }, wx: { cloud: {
        getTempFileURL: async () => {
          if (fails) throw new Error('temporary URL unavailable')
          return { fileList: [{ fileID, status: -1 }] }
        },
        downloadFile: async () => ({ tempFilePath: 'wxfile://video.mp4' }),
      } },
    })
    assert.equal(await prepareVideoSource(fileID), 'wxfile://video.mp4')
  }
  const { prepareVideoSource } = load('miniprogram/services/video.ts', { wx: { cloud: {
    downloadFile: async () => { throw new Error('permission denied') },
  } } })
  await assert.rejects(prepareVideoSource(fileID, true), /permission denied/)
  await assert.rejects(prepareVideoSource('http://example.test/video.mp4'), /HTTPS/)
  assert.equal(await prepareVideoSource(' https://example.test/video.mp4 '), 'https://example.test/video.mp4')
})

function videoPage(cloud = {}, network = 'wifi') {
  let definition
  const copied = []
  const confirmations = []
  load('miniprogram/pages/exhibit/exhibit.ts', {
    Component: options => { definition = options }, console: { warn() {} },
    wx: {
      cloud, getNetworkType: async () => ({ networkType: network }),
      showModal: async options => { confirmations.push(options); return { confirm: true } },
      createVideoContext: () => ({ pause() {} }),
      setClipboardData: options => { copied.push(options.data) },
    },
  })
  const page = {
    data: { ...definition.data, id: 'a', exhibit: { videoUrl: fileID } },
    setData(patch) { Object.assign(this.data, patch) },
    selectComponent: () => ({ pause() {} }),
  }
  Object.assign(page, definition.methods)
  return { page, copied, confirmations }
}

test('真机网络播放失败后自动下载并播放，不需要再次点击；本地失败不无限重试', async () => {
  let downloads = 0
  const { page, copied } = videoPage({
    getTempFileURL: async () => ({ fileList: [{ fileID, tempFileURL: 'https://example.test/video.mp4' }] }),
    downloadFile: async options => {
      downloads++
      assert.equal(options.fileID, fileID)
      return { tempFilePath: 'wxfile://video.mp4' }
    },
  })
  await page.requestVideo()
  assert.equal(page.data.videoSrc, 'https://example.test/video.mp4')
  await page.onVideoError({ detail: { errMsg: 'MEDIA_ERR_NETWORK', errCode: -1 } })
  assert.equal(page.data.videoUseLocal, true)
  assert.equal(page.data.videoOpen, true)
  assert.equal(page.data.videoSrc, 'wxfile://video.mp4')
  assert.equal(page.data.videoFailed, false)
  await page.onVideoError({ detail: { errMsg: 'decode error', errCode: -2 } })
  assert.equal(downloads, 1)
  assert.match(page.data.videoErrorMessage, /H\.264/)
  assert.match(page.data.videoErrorMessage, /AAC/)
  page.copyVideoError()
  assert.match(copied[0], /decode error/)
  assert.match(copied[0], /错误码 -2/)
  assert.match(copied[0], /本地文件/)
  assert.ok(copied[0].includes(fileID))
})

test('自动下载期间重复错误不重复下载；离页或切换音频，下载结束也不能重新打开视频', async () => {
  for (const cancel of ['onHide', 'onUnload', 'onAudioRequest']) {
    let finishDownload, started
    let downloads = 0
    const downloadStarted = new Promise(resolve => { started = resolve })
    const { page } = videoPage({
      getTempFileURL: async () => ({ fileList: [{ fileID, tempFileURL: 'https://example.test/video.mp4' }] }),
      downloadFile: () => new Promise(resolve => {
        downloads++
        finishDownload = resolve
        started()
      }),
    })
    await page.requestVideo()
    const pending = page.onVideoError({ detail: { errMsg: 'MEDIA_ERR_NETWORK' } })
    await downloadStarted
    await page.onVideoError({ detail: { errMsg: 'MEDIA_ERR_NETWORK' } })
    assert.equal(downloads, 1)
    assert.equal(page.data.videoPending, true)
    assert.equal(page.data.videoFailed, false)
    page[cancel]()
    finishDownload({ tempFilePath: 'wxfile://video.mp4' })
    await pending
    assert.equal(page.data.videoOpen, false)
    assert.equal(page.data.videoPending, false)
    assert.equal(page.data.videoSrc, '')
  }
})

test('5G 播放确认一次即可，网络错误自动回退无需二次确认；下载失败显示原因', async () => {
  let downloads = 0
  const { page, confirmations } = videoPage({
    getTempFileURL: async () => ({ fileList: [{ fileID, tempFileURL: 'https://example.test/video.mp4' }] }),
    downloadFile: async () => { downloads++; throw new Error('downloadFile:fail network disconnected') },
  }, '5g')
  await page.requestVideo()
  await page.onVideoError({ detail: { errMsg: 'MEDIA_ERR_NETWORK' } })
  assert.equal(confirmations.length, 1)
  assert.equal(downloads, 1)
  assert.equal(page.data.videoPending, false)
  assert.equal(page.data.videoOpen, false)
  assert.equal(page.data.videoFailed, true)
  assert.match(page.data.videoError, /downloadFile:fail network disconnected/)
})

test('离页或音频已开始后收到迟到的播放器错误，不得触发自动下载播放', async () => {
  for (const cancel of ['onHide', 'onAudioRequest']) {
    let downloads = 0
    const { page } = videoPage({
      getTempFileURL: async () => ({ fileList: [{ fileID, tempFileURL: 'https://example.test/video.mp4' }] }),
      downloadFile: async () => { downloads++; return { tempFilePath: 'wxfile://video.mp4' } },
    })
    await page.requestVideo()
    page[cancel]()
    await page.onVideoError({ detail: { errMsg: 'MEDIA_ERR_NETWORK' } })
    assert.equal(downloads, 0)
  }
})

test('准备视频时遇到权限错误，可重试且显示实际错误，不误报编码问题', async () => {
  const { page } = videoPage({ downloadFile: async () => { throw new Error('403 permission denied') } })
  page.data.videoUseLocal = true
  await page.requestVideo()
  assert.equal(page.data.videoPending, false)
  assert.equal(page.data.videoOpen, false)
  assert.equal(page.data.videoFailed, true)
  assert.match(page.data.videoError, /403 permission denied/)
  assert.match(page.data.videoErrorMessage, /权限/)
})
