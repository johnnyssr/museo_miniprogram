import { getAllExhibits, getThemes, Theme } from '../../services/exhibit'
import { Exhibit } from '../../models/exhibit'
import { getVisited } from '../../utils/visitHistory'
import { getFavorites } from '../../utils/favorites'
import { scanToExhibit } from '../../utils/scan'
import { navigate } from '../../utils/navigation'

type ExhibitRow = Exhibit & { visited: boolean; favorite: boolean }

Component({
  data: {
    themeId: '', theme: null as Theme | null, themes: [] as Theme[],
    allList: [] as Exhibit[], filteredList: [] as ExhibitRow[],
    searchKeyword: '', activeTheme: '', favoritesOnly: false,
    loading: true, failed: false, notFound: false,
    visitedCount: 0, audioCount: 0, themeNumber: '', hallLocation: '',
  },
  methods: {
    onLoad(query: Record<string, string>) {
      this.setData({ themeId: query.theme || '', favoritesOnly: query.favorites === '1' })
      return this.load()
    },
    onShow() { this.refresh() },
    onPullDownRefresh() { return this.load() },
    async load() {
      this.setData({ loading: true, failed: false, notFound: false })
      try {
        const catalog = await getThemes()
        const theme = catalog.themes.find(t => t.id === this.data.themeId) || null
        if (this.data.themeId && !theme) { this.setData({ notFound: true }); return }
        const list = await getAllExhibits(this.data.themeId)
        this.setData({ theme, themes: catalog.themes, allList: list, audioCount: list.filter(e => !!e.audioUrl).length,
          themeNumber: String(catalog.themes.findIndex(t => t.id === this.data.themeId) + 1).padStart(2, '0'),
          hallLocation: list.find(e => !!e.location)?.location || theme?.name || '',
        })
        wx.setNavigationBarTitle({ title: theme ? theme.name : this.data.favoritesOnly ? '我的收藏' : '全部展品' })
        this.refresh()
      } catch { this.setData({ failed: true }) }
      finally { this.setData({ loading: false }); wx.stopPullDownRefresh() }
    },
    refresh() {
      const visited = getVisited()
      const favorites = getFavorites()
      const keyword = this.data.searchKeyword.trim().toLowerCase()
      const filteredList = this.data.allList.filter(e =>
        (!this.data.favoritesOnly || favorites.includes(e.id)) &&
        (!this.data.activeTheme || (this.data.activeTheme === '__unassigned__' ? !e.themeId : e.themeId === this.data.activeTheme)) &&
        (!keyword || [e.name, e.id, e.summary, e.scientificName].some(value => (value || '').toLowerCase().includes(keyword)))
      ).map(e => ({ ...e, visited: visited.includes(e.id), favorite: favorites.includes(e.id) }))
      this.setData({ filteredList, visitedCount: this.data.allList.filter(e => visited.includes(e.id)).length })
    },
    onSearchInput(e: WechatMiniprogram.Input) { this.setData({ searchKeyword: e.detail.value }); this.refresh() },
    clearSearch() { this.setData({ searchKeyword: '', activeTheme: '' }); this.refresh() },
    onThemeTap(e: WechatMiniprogram.TouchEvent) { this.setData({ activeTheme: e.currentTarget.dataset.id }); this.refresh() },
    onCardTap(e: WechatMiniprogram.CustomEvent<{ id: string }>) { navigate('/pages/exhibit/exhibit?id=' + encodeURIComponent(e.detail.id)) },
    onScan() { scanToExhibit() },
    goThemes() { navigate('/pages/themes/themes') },
    goHome() { wx.reLaunch({ url: '/pages/index/index' }) },
    onShareAppMessage() {
      return { title: this.data.theme?.name || '海洋科普展馆 · 全部展品', path: '/pages/list/list' + (this.data.themeId ? '?theme=' + encodeURIComponent(this.data.themeId) : '') }
    },
    onShareTimeline() { return { title: this.data.theme?.name || '海洋科普展馆', query: this.data.themeId ? 'theme=' + encodeURIComponent(this.data.themeId) : '' } },
  },
})
