// components/exhibit-card/exhibit-card.ts —— 展品列表卡片
Component({
  properties: {
    // 期望字段：{ id, name, summary?, category?, image, visited }
    exhibit: { type: Object, value: {} as Record<string, unknown> },
  },
  data: { imageFailed: false },
  observers: { 'exhibit.image': function () { this.setData({ imageFailed: false }) } },
  methods: {
    onTap() {
      this.triggerEvent('select', { id: (this.data.exhibit as { id?: string }).id })
    },
    onImageError() { this.setData({ imageFailed: true }) },
  },
})
