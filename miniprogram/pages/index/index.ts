import { scanToExhibit } from '../../utils/scan'
import { navigate } from '../../utils/navigation'
import { HOME_IMAGE } from '../../data/reference-images'

Component({
  data: { homeImage: HOME_IMAGE },
  methods: {
    onScan() { scanToExhibit() },
    onBrowseAll() { navigate('/pages/themes/themes') },
    onShareAppMessage() {
      return { title: '广西儒艮保护区 · 海洋生物多样性科普展馆', path: '/pages/index/index' }
    },
    onShareTimeline() { return { title: '广西儒艮保护区 · 海洋生物多样性科普展馆' } },
  },
})
