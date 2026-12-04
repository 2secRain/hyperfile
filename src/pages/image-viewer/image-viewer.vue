<template>
  <div class="image-viewer-page">
    <div class="image-viewer-toolbar">
      <div class="viewer-button" @click="goBack">
        <image class="viewer-icon" src="/assets/icons/arrow_back.png" width="28" height="28" />
      </div>
      <div class="image-viewer-title">
        <text class="image-title">{{ fileName || '图片查看' }}</text>
        <text class="image-zoom-label">{{ Math.round(zoom * 100) }}%</text>
      </div>
      <div class="zoom-controls">
        <div class="zoom-button" @click="changeZoom(-0.25)">
          <image class="zoom-icon" src="/assets/icons/remove.png" width="26" height="26" />
        </div>
        <div class="zoom-button zoom-reset-button" @click="resetZoom">
          <text class="zoom-reset-label">适配</text>
        </div>
        <div class="zoom-button" @click="changeZoom(0.25)">
          <image class="zoom-icon" src="/assets/icons/add.png" width="26" height="26" />
        </div>
      </div>
    </div>
    <text v-if="loading" class="image-status">正在读取图片…</text>
    <scroller v-else-if="!error" class="image-scroll-area" scroll-x="true" scroll-y="true" show-scrollbar="false">
      <div class="image-canvas">
        <image
          class="image-content"
          :src="imageSource"
          width="100%"
          height="100%"
          :style="{width: scalePercent, height: scalePercent}"
          mode="aspectFit"
        />
      </div>
    </scroller>
    <div v-else class="image-error">
      <text class="image-error-title">无法打开图片</text>
      <text class="image-error-message">{{ error }}</text>
    </div>
  </div>
</template>

<script>
import { fs } from '../../utils/FileSystem/FileSystem.js'
import { encodeBase64, normalizeFileBytes, scaleImagePercent } from '../../utils/FileViewer.js'

const IMAGE_MIME_TYPES = {
  JPG: 'image/jpeg',
  JPEG: 'image/jpeg',
  PNG: 'image/png',
  GIF: 'image/gif',
  WEBP: 'image/webp',
  BMP: 'image/bmp'
}

function isDirectory(stat) {
  if (!stat) return false
  if (typeof stat.isDirectory === 'function') return stat.isDirectory()
  return stat.isDirectory === true
}

function imageBytes(content) {
  if (typeof ArrayBuffer !== 'undefined' && content instanceof ArrayBuffer) {
    return new Uint8Array(content)
  }
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView
    && ArrayBuffer.isView(content)) {
    return new Uint8Array(content.buffer, content.byteOffset, content.byteLength)
  }
  return normalizeFileBytes(content)
}

export default {
  name: 'image-viewer',
  data() {
    return {
      filePath: '',
      fileName: '',
      imageSource: '',
      zoom: 1,
      error: '',
      loading: false,
      loadGeneration: 0
    }
  },
  computed: {
    scalePercent() {
      return scaleImagePercent(this.zoom)
    }
  },
  methods: {
    onLoad(options) {
      this.loadTarget(options)
    },
    onShow() {
      if (!this.filePath) this.loadTarget()
    },
    onNewOptions(options) {
      this.loadTarget(options)
    },
    onUnload() {
      this.loadGeneration++
    },
    async loadTarget(options) {
      const target = options || (this.$page && this.$page.options) || {}
      if (!target.path) {
        this.error = '文件路径无效'
        return
      }
      const generation = ++this.loadGeneration
      const path = String(target.path)
      const extension = path.split('.').pop().toUpperCase()
      this.filePath = path
      this.fileName = String(target.name || target.path)
      this.imageSource = ''
      this.error = ''
      this.zoom = 1
      this.loading = true
      try {
        const stat = await fs.stat(path)
        if (generation !== this.loadGeneration) return
        if (isDirectory(stat)) throw new Error('目标路径是文件夹')
        const content = await fs.readFile(path)
        if (generation !== this.loadGeneration) return
        if (typeof content === 'string') {
          if (!content.length) throw new Error('图片文件为空')
          this.imageSource = path
        } else {
          const bytes = imageBytes(content)
          if (!bytes.length) throw new Error('图片文件为空')
          const mime = IMAGE_MIME_TYPES[extension] || 'application/octet-stream'
          this.imageSource = 'data:' + mime + ';base64,' + encodeBase64(bytes)
        }
      } catch (e) {
        if (generation === this.loadGeneration) {
          this.error = e && e.message ? e.message : String(e)
        }
      } finally {
        if (generation === this.loadGeneration) this.loading = false
      }
    },
    changeZoom(delta) {
      const next = Math.max(0.5, Math.min(3, this.zoom + delta))
      this.zoom = Math.round(next * 100) / 100
    },
    resetZoom() {
      this.zoom = 1
    },
    goBack() {
      this.$page.finish()
    }
  }
}
</script>

<style lang="less">
@import '../../styles/material.less';

.image-viewer-page { width: 100%; height: 100%; display: flex; flex-direction: column; background-color: #111827; }
.image-viewer-toolbar { width: 100%; height: 58px; min-height: 58px; display: flex; flex-direction: row; align-items: center; padding-left: 8px; padding-right: 10px; background-color: #1f2937; }
.viewer-button { width: 48px; height: 46px; min-width: 48px; display: flex; align-items: center; justify-content: center; border-radius: 8px; background-color: #374151; }
.viewer-icon { width: 28px; height: 28px; }
.image-viewer-title { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; padding-left: 10px; }
.image-title { color: #f9fafb; font-size: 17px; font-weight: bold; }
.image-zoom-label { margin-top: 3px; color: #9ca3af; font-size: 13px; }
.zoom-controls { display: flex; flex-direction: row; align-items: center; }
.zoom-button { width: 46px; height: 44px; display: flex; align-items: center; justify-content: center; margin-left: 5px; border-radius: 8px; background-color: #374151; }
.zoom-reset-button { width: 58px; }
.zoom-icon { width: 26px; height: 26px; }
.zoom-reset-label { color: #f9fafb; font-size: 15px; }
.image-status { flex: 1; align-items: center; justify-content: center; color: #d1d5db; font-size: 17px; }
.image-scroll-area { flex: 1; width: 100%; min-height: 0; background-color: #111827; }
.image-canvas { width: 100%; height: 100%; min-width: 100%; min-height: 100%; display: flex; align-items: center; justify-content: center; }
.image-content { width: 100%; height: 100%; }
.image-error { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; text-align: center; }
.image-error-title { margin-bottom: 10px; color: #fecaca; font-size: 20px; font-weight: bold; }
.image-error-message { color: #d1d5db; font-size: 15px; }
</style>
