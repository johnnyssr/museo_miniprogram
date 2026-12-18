<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import { fetchExhibits, createExhibit, updateExhibit } from '../cloudbase'
import { emptyExhibit, exhibitImages, type Exhibit } from '../types/exhibit'
import { THEMES } from '../constants/themes'
import { friendlyError } from '../utils/errors'
import MediaField from '../components/MediaField.vue'
import MultiImageField from '../components/MultiImageField.vue'

const route = useRoute()
const router = useRouter()

// 路由带 :id（即 exhibitId）则为编辑模式
const editingId = computed(() => route.params.id as string | undefined)
const isEdit = computed(() => !!editingId.value)

const formRef = ref<FormInstance>()
const model = ref<Exhibit>(emptyExhibit())
const loading = ref(false)
const saving = ref(false)
const loadFailed = ref(false)

// 未保存离开保护：加载后记录快照，与当前表单比较得出是否有改动
const pristine = ref('')
const bypassGuard = ref(false)
const dirty = computed(() => JSON.stringify(model.value) !== pristine.value)

const rules: FormRules = {
  exhibitId: [{ required: true, message: '请输入展品编号', trigger: 'blur' }],
  name: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  themeId: [{ required: true, message: '请选择主题展区', trigger: 'change' }],
  summary: [{ validator: (_rule, value, callback) => {
    if (Array.from(value || '').length > 30) callback(new Error('文字简介最多 30 字'))
    else callback()
  }, trigger: 'blur' }],
}

async function load() {
  if (!isEdit.value) {
    model.value.themeId = THEMES.find(t => t.id === route.query.theme)?.id || ''
    return
  }
  loading.value = true
  loadFailed.value = false
  try {
    const list = await fetchExhibits()
    const found = list.find((e) => e.exhibitId === editingId.value)
    if (!found) {
      ElMessage.error('未找到该展品')
      bypassGuard.value = true
      router.replace('/exhibits')
      return
    }
    model.value = { ...emptyExhibit(), ...found }
    // 归一化图集：旧数据只有单 image 时，转成 images 数组供多图编辑器显示
    model.value.images = exhibitImages(found)
    const legacyLabels: Record<string, string[]> = { bodyLength: ['体长', '成年体长'], diet: ['食性', '主要食性'], lifespan: ['寿命', '游动寿命'], habitat: ['栖息地', '栖息环境'] }
    for (const key of ['bodyLength', 'diet', 'lifespan', 'habitat'] as const) {
      model.value[key] = found[key] ?? found.facts?.find(f => legacyLabels[key].includes(f.label))?.value ?? ''
    }
  } catch (err) {
    loadFailed.value = true
    ElMessage.error(friendlyError(err, '加载失败'))
  } finally {
    loading.value = false
  }
}

async function onSave() {
  if (!formRef.value || saving.value || loading.value || loadFailed.value) return
  try {
    await formRef.value.validate()
  } catch {
    return // 校验不通过
  }
  if (saving.value) return
  saving.value = true
  try {
    if (isEdit.value) {
      await updateExhibit(model.value)
      ElMessage.success('已保存')
    } else {
      await createExhibit(model.value)
      ElMessage.success('已创建')
    }
    bypassGuard.value = true
    router.replace('/exhibits')
  } catch (err) {
    ElMessage.error(friendlyError(err, '保存失败'))
  } finally {
    saving.value = false
  }
}

function onCancel() {
  router.replace('/exhibits')
}

// 路由内跳走时，若有未保存改动则二次确认
onBeforeRouteLeave(async () => {
  if (bypassGuard.value || !dirty.value) return true
  try {
    await ElMessageBox.confirm('当前有未保存的修改，确定离开吗？', '离开确认', {
      type: 'warning', confirmButtonText: '离开', cancelButtonText: '留下',
    })
    return true
  } catch {
    return false
  }
})

// 关闭 / 刷新浏览器标签时的原生拦截
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value && !bypassGuard.value) {
    e.preventDefault()
    e.returnValue = ''
  }
}

onMounted(async () => {
  await load()
  pristine.value = JSON.stringify(model.value)
  window.addEventListener('beforeunload', onBeforeUnload)
})
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))
</script>

<template>
  <div class="edit-wrap" v-loading="loading">
    <h2 class="edit-title">{{ isEdit ? '编辑展品' : '新增展品' }}</h2>
    <el-alert v-if="loadFailed" title="加载失败，请刷新页面后重试" type="error" :closable="false" />

    <el-form ref="formRef" :model="model" :rules="rules" label-width="90px">
      <el-form-item label="展品编号" prop="exhibitId">
        <el-input v-model="model.exhibitId" :disabled="isEdit" placeholder="如 exhibit-004" />
      </el-form-item>
      <el-form-item label="名称" prop="name">
        <el-input v-model="model.name" placeholder="展品名称" />
      </el-form-item>
      <el-form-item label="文字简介" prop="summary">
        <el-input v-model="model.summary" type="textarea" :rows="2" maxlength="30" show-word-limit placeholder="30 字以内的展品简介" />
      </el-form-item>
      <el-form-item label="主题展区" prop="themeId">
        <el-select v-model="model.themeId" placeholder="请选择所属主题" style="width: 100%">
          <el-option v-for="t in THEMES" :key="t.id" :label="t.name" :value="t.id" />
        </el-select>
        <span v-if="model.category" class="legacy-hint">旧分类：{{ model.category }}（供归类参考）</span>
      </el-form-item>
      <el-form-item label="展区排序">
        <el-input-number v-model="model.sortOrder" :min="0" :precision="0" />
        <span class="legacy-hint">数值越小越靠前</span>
      </el-form-item>
      <el-form-item label="学名">
        <el-input v-model="model.scientificName" placeholder="如 Dugong dugon（选填）" />
      </el-form-item>
      <el-form-item label="保护级别">
        <el-select v-model="model.protectionLevel" filterable allow-create default-first-option clearable placeholder="选择或填写保护等级" style="width: 100%">
          <el-option v-for="level in ['国家一级保护动物', '国家二级保护动物', '地方重点保护动物', '非重点保护动物', '不适用']" :key="level" :label="level" :value="level" />
        </el-select>
      </el-form-item>
      <el-form-item label="展品位置">
        <el-input v-model="model.location" placeholder="如 一楼 A 厅 · 儒艮展区（选填）" />
      </el-form-item>
      <el-divider content-position="left">主要特点 · 非动物展品可填写“不适用”</el-divider>
      <el-form-item label="体长"><el-input v-model="model.bodyLength" placeholder="如 2.4–3.0 m" maxlength="100" /></el-form-item>
      <el-form-item label="食性"><el-input v-model="model.diet" placeholder="如 浅海海草" maxlength="100" /></el-form-item>
      <el-form-item label="寿命"><el-input v-model="model.lifespan" placeholder="如 约 70 年" maxlength="100" /></el-form-item>
      <el-form-item label="栖息地"><el-input v-model="model.habitat" placeholder="如 北部湾海草床" maxlength="100" /></el-form-item>
      <el-form-item label="详细介绍">
        <el-input v-model="model.text" type="textarea" :rows="8" placeholder="展品的详细文字介绍" />
      </el-form-item>
      <el-form-item label="图片">
        <MultiImageField v-model="model.images" />
      </el-form-item>
      <el-form-item label="音频介绍">
        <MediaField v-model="model.audioUrl" kind="audio" label="音频" />
      </el-form-item>
      <el-form-item label="视频介绍">
        <MediaField v-model="model.videoUrl" kind="video" label="视频" />
        <span class="legacy-hint">可选，未配置时小程序隐藏视频入口</span>
      </el-form-item>

      <el-form-item>
        <el-button type="primary" :loading="saving" :disabled="loading || loadFailed" @click="onSave">保存</el-button>
        <el-button :disabled="saving" @click="onCancel">取消</el-button>
      </el-form-item>
    </el-form>
  </div>
</template>

<style scoped>
.legacy-hint { color: var(--ocean-text-muted); font-size: 12px; margin-left: 8px; }
.edit-wrap {
  max-width: 640px;
  margin: 0 auto;
}
.edit-title {
  color: var(--ocean-text-strong);
  margin-bottom: 16px;
}
</style>
