<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import {
  fetchExhibits,
  deleteExhibit,
  deleteExhibitsBatch,
  toPreviewUrl,
  fetchExhibitQRCode,
  assignThemeBatch,
} from '../cloudbase'
import type { Exhibit } from '../types/exhibit'
import { exhibitImages } from '../types/exhibit'
import { THEMES, UNASSIGNED, themeName } from '../constants/themes'
import { friendlyError } from '../utils/errors'
import { collectQrCodes, exportQrZip, printQrSheet } from '../utils/qrExport'

const router = useRouter()
const route = useRoute()
const loading = ref(false)
const rows = ref<Array<Exhibit & { _thumb?: string }>>([])

// 列表筛选 / 排序 / 分页（数据量小，全部在已加载的 rows 上做客户端处理）
const keyword = ref('')
const categoryFilter = ref(typeof route.query.theme === 'string' ? route.query.theme : '')
const sortBy = ref<'exhibitId' | 'name' | 'themeId'>('exhibitId')
const sortDir = ref<'asc' | 'desc'>('asc')
const page = ref(1)
const pageSize = ref(20)

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const cat = categoryFilter.value
  const dir = sortDir.value === 'asc' ? 1 : -1
  return rows.value
    .filter(e => !kw || e.name.toLowerCase().includes(kw) || e.exhibitId.toLowerCase().includes(kw))
    .filter(e => !cat || (cat === UNASSIGNED ? !e.themeId : e.themeId === cat))
    .slice()
    .sort((a, b) => dir * String(a[sortBy.value] ?? '').localeCompare(String(b[sortBy.value] ?? ''), 'zh'))
})

// 筛选条件变化时回到第 1 页，避免停留在空白页
watch([keyword, categoryFilter], () => { page.value = 1 })
watch(() => route.query.theme, value => { categoryFilter.value = typeof value === 'string' ? value : '' })
watch(() => filtered.value.length, count => { page.value = Math.min(page.value, Math.max(1, Math.ceil(count / pageSize.value))) })
const themeCounts = computed(() => THEMES.map(t => ({ ...t, count: rows.value.filter(e => e.themeId === t.id).length })))
const unassignedCount = computed(() => rows.value.filter(e => !e.themeId).length)
const batchTheme = ref('')
const assigning = ref(false)
async function onAssignTheme() {
  if (!batchTheme.value || !selected.value.length || assigning.value) return
  assigning.value = true
  try {
    const result = await assignThemeBatch([...selected.value], batchTheme.value)
    if (result.failed.length) ElMessage.error(`归类成功 ${result.ok.length} 件，失败 ${result.failed.length} 件：${friendlyError(result.failed[0].error)}`)
    else ElMessage.success(`已将 ${result.ok.length} 件展品归入「${themeName(batchTheme.value)}」`)
    await load()
  } catch (err) { ElMessage.error(friendlyError(err, '归类失败')) }
  finally { assigning.value = false }
}

// 列头排序切换：order 为 null 时恢复默认（按编号升序）
function onSortChange({ prop, order }: { prop: string; order: string | null }) {
  if (!order || !prop) {
    sortBy.value = 'exhibitId'
    sortDir.value = 'asc'
    return
  }
  sortBy.value = prop as typeof sortBy.value
  sortDir.value = order === 'ascending' ? 'asc' : 'desc'
}

const paged = computed(() => {
  const start = (page.value - 1) * pageSize.value
  return filtered.value.slice(start, start + pageSize.value)
})

// 多选与批量操作
const selected = ref<Exhibit[]>([])
function onSelectionChange(sel: Exhibit[]) {
  selected.value = sel
}

async function onBatchDelete() {
  try {
    await ElMessageBox.confirm(
      `将删除选中的 ${selected.value.length} 条展品，删除后不可恢复。是否继续？`,
      '批量删除确认', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return // 用户取消
  }
  try {
    const res = await deleteExhibitsBatch(selected.value)
    if (res.failed.length) {
      ElMessage.error(`删除完成：成功 ${res.ok.length}，失败 ${res.failed.length}。首个失败原因：${friendlyError(res.failed[0].error)}`)
    } else {
      ElMessage.success(`已删除 ${res.ok.length} 条`)
    }
    await load()
  } catch (err) {
    ElMessage.error(friendlyError(err, '批量删除失败'))
  }
}
async function onBatchQr() {
  const action = await ElMessageBox.confirm(
    `将为选中的 ${selected.value.length} 个展品生成小程序码。选择输出方式：`,
    '批量导出小程序码',
    { distinguishCancelAndClose: true, confirmButtonText: '打包下载ZIP', cancelButtonText: '打印标签页' },
  ).then(() => 'zip').catch((a) => a === 'cancel' ? 'print' : 'abort')
  if (action === 'abort') return

  const msg = ElMessage({ message: '正在生成小程序码…', duration: 0 })
  try {
    const { ok, failed } = await collectQrCodes(selected.value)
    if (!ok.length) { ElMessage.error('小程序码生成全部失败'); return }
    if (action === 'zip') await exportQrZip(ok)
    else printQrSheet(ok)
    if (failed.length) ElMessage.warning(`${failed.length} 个生成失败，已跳过`)
  } catch (err) {
    ElMessage.error(friendlyError(err, '小程序码导出失败'))
  } finally {
    msg.close()
  }
}

// 小程序码弹窗状态
const qrVisible = ref(false)
const qrLoading = ref(false)
const qrDataUrl = ref('')
const qrError = ref('')
const qrTarget = ref<{ exhibitId: string; name: string } | null>(null)

async function load() {
  if (loading.value) return
  loading.value = true
  try {
    const list = await fetchExhibits()
    // 逐条把封面（图集第一张）的 cloud:// 换成可预览的临时 URL
    rows.value = await Promise.all(
      list.map(async (e) => ({ ...e, _thumb: await toPreviewUrl(exhibitImages(e)[0] || '').catch(() => '') })),
    )
  } catch (err) {
    ElMessage.error(friendlyError(err, '加载失败'))
  } finally {
    loading.value = false
  }
}

function goNew() {
  router.push({ path: '/exhibits/new', query: { theme: categoryFilter.value === UNASSIGNED ? '' : categoryFilter.value } })
}

function goEdit(row: Exhibit) {
  router.push(`/exhibits/${encodeURIComponent(row.exhibitId)}/edit`)
}

async function onDelete(row: Exhibit) {
  try {
    await ElMessageBox.confirm(`确定删除展品「${row.name}」（${row.exhibitId}）吗？`, '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
  } catch {
    return // 用户取消
  }
  try {
    await deleteExhibit({ _id: row._id, exhibitId: row.exhibitId })
    ElMessage.success('已删除')
    await load()
  } catch (err) {
    ElMessage.error(friendlyError(err, '删除失败'))
  }
}

// 打开弹窗后直接生成正式版小程序码
function openQR(row: Exhibit) {
  qrTarget.value = { exhibitId: row.exhibitId, name: row.name }
  qrDataUrl.value = ''
  qrError.value = ''
  qrVisible.value = true
  loadMpQR()
}

// 小程序码：调云函数生成（需配 AppSecret；正式版需小程序已发布）
async function loadMpQR() {
  if (!qrTarget.value) return
  qrLoading.value = true
  qrError.value = ''
  qrDataUrl.value = ''
  try {
    qrDataUrl.value = await fetchExhibitQRCode(qrTarget.value.exhibitId, 'release')
  } catch (err) {
    qrError.value = friendlyError(err, '生成小程序码失败')
  } finally {
    qrLoading.value = false
  }
}

function downloadQR() {
  if (!qrDataUrl.value || !qrTarget.value) return
  const a = document.createElement('a')
  a.href = qrDataUrl.value
  a.download = `qrcode-mp-${qrTarget.value.exhibitId}.png`
  a.click()
}

onMounted(load)
</script>

<template>
  <div class="list-wrap">
    <h2>按主题维护展品</h2>
    <div class="theme-grid">
      <button v-for="t in themeCounts" :key="t.id" :class="['theme-tile', { active: categoryFilter === t.id }]" @click="categoryFilter = categoryFilter === t.id ? '' : t.id">
        <strong>{{ t.name }}</strong><span>{{ t.count }} 件展品</span>
      </button>
      <button :class="['theme-tile', { active: categoryFilter === UNASSIGNED }]" @click="categoryFilter = UNASSIGNED"><strong>待归类</strong><span>{{ unassignedCount }} 件展品</span></button>
    </div>
    <el-alert v-if="unassignedCount" class="migration-hint" type="info" :closable="false" :title="`有 ${unassignedCount} 件旧展品待归类，可筛选后勾选并批量设置主题。`" />
    <div class="toolbar">
      <el-button type="primary" @click="goNew">新增展品</el-button>
      <div class="toolbar-right">
        <el-button :icon="Refresh" @click="load">刷新</el-button>
      </div>
    </div>

    <div class="filter-bar">
      <el-input v-model="keyword" placeholder="搜索名称/编号" clearable style="width: 220px" />
      <el-select v-model="categoryFilter" clearable placeholder="全部主题" style="width: 240px">
        <el-option v-for="t in THEMES" :key="t.id" :label="t.name" :value="t.id" />
        <el-option label="待归类" :value="UNASSIGNED" />
      </el-select>
    </div>

    <div v-if="selected.length" class="batch-bar">
      <span>已选 {{ selected.length }} 项</span>
      <el-select v-model="batchTheme" placeholder="选择目标主题" style="width: 220px" :disabled="assigning">
        <el-option v-for="t in THEMES" :key="t.id" :label="t.name" :value="t.id" />
      </el-select>
      <el-button type="primary" :disabled="!batchTheme" :loading="assigning" @click="onAssignTheme">批量归类</el-button>
      <el-button type="danger" plain :disabled="assigning" @click="onBatchDelete">批量删除</el-button>
      <el-button type="primary" plain @click="onBatchQr">批量导出小程序码</el-button>
    </div>

    <el-skeleton v-if="loading && !rows.length" :rows="6" animated class="list-skeleton" />
    <el-table
      v-else
      :data="paged"
      v-loading="loading"
      border
      stripe
      @selection-change="onSelectionChange"
      @sort-change="onSortChange"
    >
      <template #empty>
        <el-empty :description="keyword || categoryFilter ? '没有匹配的展品' : '暂无展品'" />
      </template>
      <el-table-column type="selection" width="48" />
      <el-table-column label="图片" width="90">
        <template #default="{ row }">
          <el-image
            v-if="row._thumb"
            :src="row._thumb"
            fit="cover"
            style="width: 56px; height: 56px; border-radius: 6px"
          />
          <span v-else class="muted">无</span>
        </template>
      </el-table-column>
      <el-table-column prop="exhibitId" label="编号" width="140" sortable="custom" />
      <el-table-column prop="name" label="名称" min-width="160" sortable="custom" />
      <el-table-column prop="summary" label="简述" min-width="160" show-overflow-tooltip />
      <el-table-column prop="themeId" label="主题展区" min-width="180" sortable="custom">
        <template #default="{ row }"><el-tag :type="row.themeId ? 'primary' : 'warning'">{{ themeName(row.themeId) }}</el-tag></template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="goEdit(row)">编辑</el-button>
          <el-button link type="success" @click="openQR(row)">小程序码</el-button>
          <el-button link type="danger" @click="onDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-pagination
      v-if="!loading || rows.length"
      class="pager"
      layout="total, prev, pager, next, sizes"
      :total="filtered.length"
      :page-size="pageSize"
      :current-page="page"
      :page-sizes="[10, 20, 50, 100]"
      @current-change="page = $event"
      @size-change="pageSize = $event; page = 1"
    />

    <el-dialog v-model="qrVisible" title="展品小程序码" width="360">
      <div v-if="qrTarget" class="qr-body">
        <p class="qr-meta">{{ qrTarget.name }}（{{ qrTarget.exhibitId }}）</p>

        <div class="qr-canvas" v-loading="qrLoading">
          <el-image v-if="qrDataUrl" :src="qrDataUrl" style="width: 240px; height: 240px" />
          <el-alert v-else-if="qrError" :title="qrError" type="error" :closable="false" show-icon />
        </div>

        <el-alert
          type="info"
          :closable="false"
          title="小程序码：微信原生扫一扫也能进。需小程序已发布正式版后，游客扫码才生效。"
        />
      </div>
      <template #footer>
        <el-button @click="qrVisible = false">关闭</el-button>
        <el-button type="primary" :disabled="!qrDataUrl" @click="downloadQR">下载 PNG</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.theme-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 16px 0; }
.theme-tile { display: flex; flex-direction: column; gap: 10px; padding: 18px; text-align: left; border: 1px solid var(--el-border-color); border-radius: 12px; background: white; color: var(--ocean-text-strong); cursor: pointer; }
.theme-tile.active { border-color: var(--ocean-primary); background: var(--ocean-primary-bg); }
.theme-tile span { color: var(--ocean-text-muted); }
.migration-hint { margin-bottom: 16px; }
.list-wrap {
  max-width: 960px;
  margin: 0 auto;
}
.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.filter-bar {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}
.batch-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  background: var(--ocean-primary-bg);
  border-radius: 6px;
  margin-bottom: 12px;
}
.pager {
  margin-top: 16px;
  display: flex;
  justify-content: flex-end;
}
.list-skeleton {
  padding: 16px 0;
}
.muted {
  color: var(--ocean-text-muted);
}
.qr-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.qr-meta {
  margin: 0;
  font-weight: 600;
  color: var(--ocean-text-strong);
}
.qr-canvas {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 240px;
  min-height: 240px;
}
</style>
