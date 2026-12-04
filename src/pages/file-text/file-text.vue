<template>
  <div class="file-text-page">
    <div class="file-text-toolbar">
      <div class="viewer-button viewer-back-button" @click="goBack">
        <image class="viewer-icon" src="/assets/icons/arrow_back.png" width="28" height="28" />
      </div>
      <div class="file-text-title">
        <text class="viewer-title">{{ fileName || '文本查看' }}</text>
        <text class="viewer-subtitle">{{ extension || '文件' }} · {{ modeLabel }}</text>
      </div>
      <div class="text-mode-tabs">
        <div :class="mode === 'source' ? 'text-mode-button text-mode-active' : 'text-mode-button'" @click="mode = 'source'">
          <text class="text-mode-label">原文</text>
        </div>
        <div v-if="structuredTree" :class="mode === 'tree' ? 'text-mode-button text-mode-active' : 'text-mode-button'" @click="mode = 'tree'">
          <text class="text-mode-label">结构</text>
        </div>
      </div>
    </div>

    <text v-if="loading" class="viewer-message">正在读取文件…</text>
    <div v-else-if="error" class="viewer-message viewer-error">
      <text class="viewer-message-title">无法查看文件</text>
      <text class="viewer-message-body">{{ error }}</text>
    </div>
    <div v-else class="file-text-content">
      <div v-if="warning" class="preview-warning">
        <text class="preview-warning-text">{{ warning }}</text>
      </div>
      <scroller v-if="binary" class="source-scroll" scroll-y="true" show-scrollbar="false">
        <div class="hex-line" v-for="(line, index) in hexLines" :key="index">
          <text class="hex-line-text">{{ line }}</text>
        </div>
      </scroller>
      <scroller v-else-if="mode === 'tree' && structuredTree" class="tree-scroll" scroll-y="true" show-scrollbar="false">
        <div
          :class="row.hasChildren ? 'tree-row tree-row-expandable' : 'tree-row'"
          v-for="row in treeRows"
          :key="row.id"
          :style="{paddingLeft: (12 + row.depth * 18) + 'px'}"
          @click="toggleNode(row.id)"
        >
          <text class="tree-toggle">{{ row.hasChildren ? (row.expanded ? '−' : '+') : '·' }}</text>
          <text class="tree-name">{{ row.name }}</text>
          <text class="tree-summary">{{ row.summary }}</text>
        </div>
        <text v-if="treeRows.length >= 1000" class="source-limit-note">结构节点较多，仅显示前 1000 项</text>
      </scroller>
      <scroller v-else class="source-scroll" scroll-y="true" show-scrollbar="false">
        <div class="source-line" v-for="(line, index) in sourceRows" :key="index">
          <text class="source-line-number">{{ line.number }}</text>
          <text
            v-for="(token, tokenIndex) in line.tokens"
            :key="tokenIndex"
            :class="'source-token source-token-' + token.kind"
          >{{ token.displayText }}</text>
        </div>
        <text v-if="sourceRowsTruncated" class="source-limit-note">内容较长，后续行未显示；请使用其他工具查看完整文件。</text>
      </scroller>
    </div>
  </div>
</template>

<script>
import { execShell } from '../../utils/FileSystem/FileSystem.js'
import {
  MAX_PREVIEW_BYTES,
  decodeBase64,
  decodeUtf8,
  flattenTree,
  isLikelyBinary,
  languageForExtension,
  limitPreviewBytes,
  makeHexPreview,
  makeSourceRows,
  parseJsonTree,
  parseXmlTree
} from '../../utils/FileViewer.js'

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'"
}

async function readPrefix(path, limit) {
  const quoted = shellQuote(path)
  const command = 'if [ -r ' + quoted + ' ]; then head -c ' + (limit + 1)
    + ' -- ' + quoted + ' 2>/dev/null | base64; else exit 1; fi'
  const encoded = await execShell(command)
  return decodeBase64(encoded)
}

export default {
  name: 'file-text',
  data() {
    return {
      filePath: '',
      fileName: '',
      extension: '',
      fileSize: 0,
      loading: false,
      error: '',
      warning: '',
      mode: 'source',
      content: '',
      binary: false,
      hexLines: [],
      structuredTree: null,
      treeError: '',
      expandedIds: [],
      sourceRows: [],
      sourceRowsTruncated: false,
      loadGeneration: 0
    }
  },
  computed: {
    language() {
      return languageForExtension(this.extension)
    },
    modeLabel() {
      if (this.binary) return '十六进制预览'
      if (this.mode === 'tree' && this.structuredTree) return '结构视图'
      if (this.language !== 'plain') return '语法高亮'
      return '纯文本'
    },
    treeRows() {
      return flattenTree(this.structuredTree, this.expandedIds)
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
      if (this.filePath === target.path && (this.loading || this.content || this.binary)) return
      const generation = ++this.loadGeneration
      this.filePath = String(target.path)
      this.fileName = String(target.name || target.path)
      this.extension = String(target.extension || '').toUpperCase()
      this.fileSize = Number(target.size) || 0
      this.loading = true
      this.error = ''
      this.warning = ''
      this.content = ''
      this.binary = false
      this.hexLines = []
      this.sourceRows = []
      this.sourceRowsTruncated = false
      this.structuredTree = null
      this.treeError = ''
      this.expandedIds = []
      this.mode = 'source'
      try {
        const bytes = await readPrefix(this.filePath, MAX_PREVIEW_BYTES)
        if (generation !== this.loadGeneration) return
        const bounded = limitPreviewBytes(bytes)
        const wasTruncated = bounded.truncated || this.fileSize > MAX_PREVIEW_BYTES
        const previewBytes = bounded.bytes
        this.binary = isLikelyBinary(previewBytes)
        if (this.binary) {
          this.hexLines = makeHexPreview(previewBytes)
          this.warning = '检测到疑似二进制内容，以下为文件开头的十六进制预览。'
          if (wasTruncated) this.warning += ' 文件超过 128 KB，仅读取开头部分。'
        } else {
          this.content = decodeUtf8(previewBytes).replace(/^\uFEFF/, '')
          const lines = makeSourceRows(this.content, this.language)
          this.sourceRows = lines.rows
          this.sourceRowsTruncated = lines.truncated
          if (this.sourceRowsTruncated) this.warning = '文本行数较多，已限制屏幕渲染数量。'
          if (this.language === 'json' || this.extension === 'JSONC') {
            try {
              this.structuredTree = parseJsonTree(this.content)
            } catch (e) {
              this.treeError = 'JSON 解析失败，已保留原文查看。'
            }
          } else if (this.language === 'xml') {
            try {
              this.structuredTree = parseXmlTree(this.content)
            } catch (e) {
              this.treeError = 'XML 解析失败，已保留原文查看。'
            }
          }
          if (this.structuredTree) {
            this.mode = 'tree'
            this.expandedIds = [this.structuredTree[0].id]
          } else if (this.treeError) {
            this.warning = this.treeError
          }
          if (wasTruncated) {
            this.warning = (this.warning ? this.warning + ' ' : '')
              + '文件超过 128 KB，仅显示前 128 KB，避免一次加载过大内容。'
          }
        }
      } catch (e) {
        if (generation === this.loadGeneration) {
          this.error = e && e.message ? e.message : String(e)
        }
      } finally {
        if (generation === this.loadGeneration) this.loading = false
      }
    },
    toggleNode(id) {
      const index = this.expandedIds.indexOf(id)
      const next = this.expandedIds.slice()
      if (index >= 0) next.splice(index, 1)
      else next.push(id)
      this.expandedIds = next
    },
    goBack() {
      this.$page.finish()
    }
  }
}
</script>

<style lang="less">
@import '../../styles/material.less';

.file-text-page { width: 100%; height: 100%; display: flex; flex-direction: column; background-color: #111827; }
.file-text-toolbar { width: 100%; height: 58px; min-height: 58px; display: flex; flex-direction: row; align-items: center; padding-left: 8px; padding-right: 10px; background-color: #1f2937; }
.viewer-button { width: 48px; height: 46px; min-width: 48px; display: flex; align-items: center; justify-content: center; border-radius: 8px; background-color: #374151; }
.viewer-icon { width: 28px; height: 28px; }
.file-text-title { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; padding-left: 10px; padding-right: 8px; }
.viewer-title { color: #f9fafb; font-size: 17px; font-weight: bold; }
.viewer-subtitle { margin-top: 3px; color: #9ca3af; font-size: 13px; }
.text-mode-tabs { display: flex; flex-direction: row; align-items: center; }
.text-mode-button { min-width: 54px; height: 42px; display: flex; align-items: center; justify-content: center; padding-left: 8px; padding-right: 8px; border-radius: 7px; background-color: #374151; }
.text-mode-active { background-color: #2563eb; }
.text-mode-label { color: #f9fafb; font-size: 15px; }
.viewer-message { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; color: #e5e7eb; font-size: 17px; text-align: center; }
.viewer-error { color: #fecaca; }
.viewer-message-title { margin-bottom: 10px; font-size: 20px; font-weight: bold; }
.viewer-message-body { color: #d1d5db; font-size: 15px; }
.file-text-content { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.preview-warning { min-height: 36px; display: flex; justify-content: center; padding: 7px 12px; background-color: #422006; }
.preview-warning-text { color: #fde68a; font-size: 13px; text-align: center; }
.source-scroll { flex: 1; width: 100%; min-height: 0; padding: 6px 0; background-color: #111827; }
.source-line { width: 100%; min-height: 22px; display: flex; flex-direction: row; align-items: flex-start; padding-left: 8px; padding-right: 8px; }
.source-line-number { width: 42px; min-width: 42px; color: #6b7280; font-size: 13px; line-height: 20px; text-align: right; padding-right: 10px; }
.source-token { color: #e5e7eb; font-size: 14px; line-height: 20px; font-family: monospace; }
.source-token-keyword { color: #c4b5fd; }
.source-token-string { color: #86efac; }
.source-token-comment { color: #9ca3af; }
.source-token-number { color: #fca5a5; }
.source-token-tag { color: #7dd3fc; }
.source-token-attribute { color: #fcd34d; }
.source-token-punctuation { color: #a5b4fc; }
.hex-line { min-height: 24px; display: flex; flex-direction: row; padding-left: 12px; padding-right: 12px; }
.hex-line-text { color: #fca5a5; font-size: 14px; line-height: 22px; font-family: monospace; }
.tree-scroll { flex: 1; width: 100%; min-height: 0; padding: 8px 8px 16px 8px; background-color: #111827; }
.tree-row { width: 100%; min-height: 38px; display: flex; flex-direction: row; align-items: center; padding-right: 10px; border-bottom-width: 1px; border-bottom-color: #263244; }
.tree-row-expandable { background-color: #172033; }
.tree-toggle { width: 26px; min-width: 26px; color: #93c5fd; font-size: 18px; text-align: center; }
.tree-name { max-width: 45%; color: #bfdbfe; font-size: 15px; font-weight: bold; }
.tree-summary { flex: 1; color: #d1d5db; font-size: 14px; }
.source-limit-note { display: flex; min-height: 38px; align-items: center; padding-left: 12px; color: #fcd34d; font-size: 14px; }
</style>
