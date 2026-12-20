<template>
  <div class="stage-page">
    <div class="stage-main">
      <div class="wallpaper-clip">
        <image
          class="wallpaper-image"
          :src="wallpaperSource"
          :style="wallpaperStyle"
          @load="onWallpaperLoad"
          @error="onWallpaperError"
        />
      </div>

      <div class="glass-layer"></div>

      <div class="dim-layer" v-if="mode === 'launcher'"></div>

      <div class="home-layer" v-if="mode === 'home'">
        <div class="clock-group">
          <text class="clock-time desktop-text">{{ timeText }}</text>
          <text class="clock-weekday-en desktop-text">{{ weekdayEn }}</text>
          <text class="clock-weekday-cn desktop-text">{{ weekdayCn }}</text>
        </div>
        <div class="music-capsule" @click="onMusicTap">
          <image class="music-icon" src="/assets/desktop/play_arrow.png" />
          <text class="music-title desktop-text">{{ musicTitle }}</text>
        </div>
      </div>

      <div class="launcher-layer" v-else>
        <text class="launcher-title desktop-text">应用</text>
        <scroller class="launcher-scroll" scroll-y="true" show-scrollbar="false">
          <div class="launcher-rows" v-if="appRows.length > 0">
            <div class="launcher-row" v-for="(row, rowIndex) in appRows" :key="rowIndex">
              <div class="launcher-card" v-for="app in row" :key="app.appid" @click="launchApp(app)">
                <div class="launcher-icon-box">
                  <image class="launcher-app-icon" src="/assets/icons/package.png" />
                </div>
                <text class="launcher-app-name desktop-text">{{ app.name || app.appid }}</text>
              </div>
            </div>
          </div>
          <text class="launcher-empty desktop-text" v-else>暂无已安装应用</text>
        </scroller>
      </div>

      <div class="stage-toast" v-if="toast">
        <text class="toast-label desktop-text">{{ toast }}</text>
      </div>
    </div>

    <div class="stage-side">
      <div class="side-primary" @click="toggleMode">
        <div class="side-ring-outer">
          <div class="side-ring-inner"></div>
        </div>
      </div>
      <div class="side-pill"></div>
    </div>
  </div>
</template>

<script>
import { fs } from '../../utils/FileSystem/FileSystem.js'

const OWN_APP_ID = '8026111800000002'
const DEFAULT_WALLPAPER = '/assets/desktop/wallpaper.jpg'
const WALLPAPER_CONFIG_FILE = '/userdisk/HyperApps_Root/config/desktop.json'
const VIEW_WIDTH = 710
const VIEW_HEIGHT = 254
const DEFAULT_DIMENSIONS = { width: 1420, height: 888 }
const WEEKDAY_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function pad2(value) {
  return value < 10 ? '0' + value : String(value)
}

function isDirectory(stat) {
  if (!stat) return false
  if (typeof stat.isDirectory === 'function') return stat.isDirectory()
  return stat.isDirectory === true
}

function toByteArray(value) {
  if (!value) return null
  if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) return new Uint8Array(value)
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength || value.length || 0)
  }
  if (typeof value.byteLength === 'number' && typeof value.buffer !== 'undefined') {
    return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength)
  }
  if (Array.isArray(value)) return Uint8Array.from(value)
  if (typeof value.length === 'number') return Uint8Array.from(value)
  return null
}

function parsePngSize(bytes) {
  if (bytes.length < 24) return null
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4E || bytes[3] !== 0x47) return null
  const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0
  const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0
  if (!width || !height) return null
  return { width: width, height: height }
}

function parseJpegSize(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) return null
  let index = 2
  while (index + 9 < bytes.length) {
    if (bytes[index] !== 0xFF) {
      index++
      continue
    }
    let marker = bytes[index + 1]
    while (marker === 0xFF) {
      index++
      marker = bytes[index + 1]
    }
    if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
      index += 2
      continue
    }
    if (marker === 0xD9 || marker === 0xDA) break
    if (index + 4 >= bytes.length) break
    const length = (bytes[index + 2] << 8) + bytes[index + 3]
    if (length < 2) break
    const isStartOfFrame = marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC
    if (isStartOfFrame) {
      if (index + 9 >= bytes.length) break
      const height = (bytes[index + 5] << 8) + bytes[index + 6]
      const width = (bytes[index + 7] << 8) + bytes[index + 8]
      if (width && height) return { width: width, height: height }
      break
    }
    index += 2 + length
  }
  return null
}

export default {
  name: 'desktop',
  data() {
    return {
      mode: 'home',
      now: new Date(),
      clockTimer: null,
      toast: '',
      toastTimer: null,
      apps: [],
      appsError: '',
      wallpaperPath: '',
      wallpaperSource: DEFAULT_WALLPAPER,
      wallpaperMode: 'asset',
      wallpaperUseCustom: false,
      wallpaperDims: { width: DEFAULT_DIMENSIONS.width, height: DEFAULT_DIMENSIONS.height },
      wallpaperGeneration: 0,
      appsGeneration: 0,
      musicTitle: '标题标题'
    }
  },
  computed: {
    timeText() {
      return pad2(this.now.getHours()) + ':' + pad2(this.now.getMinutes())
    },
    weekdayEn() {
      return WEEKDAY_EN[this.now.getDay()] || ''
    },
    weekdayCn() {
      return WEEKDAY_CN[this.now.getDay()] || ''
    },
    appRows() {
      const rows = []
      for (let i = 0; i < this.apps.length; i += 2) {
        rows.push(this.apps.slice(i, i + 2))
      }
      return rows
    },
    wallpaperStyle() {
      const dims = this.wallpaperDims || DEFAULT_DIMENSIONS
      const scale = Math.max(VIEW_WIDTH / dims.width, VIEW_HEIGHT / dims.height)
      const width = dims.width * scale
      const height = dims.height * scale
      return {
        width: this.formatPx(width),
        height: this.formatPx(height),
        left: this.formatPx(-(width - VIEW_WIDTH) / 2),
        top: this.formatPx(-(height - VIEW_HEIGHT) / 2)
      }
    }
  },
  methods: {
    onLoad() {
      this.refreshClock()
      this.startClock()
      this.loadWallpaper()
      this.refreshApps()
    },
    onShow() {
      this.refreshClock()
      this.startClock()
      this.loadWallpaper()
      this.refreshApps()
    },
    onHide() {
      this.stopClock()
    },
    onUnload() {
      this.wallpaperGeneration++
      this.appsGeneration++
      this.stopClock()
    },
    onDestroy() {
      this.wallpaperGeneration++
      this.appsGeneration++
      this.stopClock()
    },
    formatPx(value) {
      const rounded = Math.round(value * 100) / 100
      return (Math.abs(rounded) < 0.01 ? 0 : rounded) + 'px'
    },
    refreshClock() {
      this.now = new Date()
    },
    startClock() {
      this.stopClock()
      this.clockTimer = this.$page.setInterval(() => {
        this.refreshClock()
      }, 1000)
    },
    stopClock() {
      if (this.clockTimer !== null && this.clockTimer !== undefined) {
        this.$page.clearTimer(this.clockTimer)
        this.clockTimer = null
      }
    },
    toggleMode() {
      this.mode = this.mode === 'home' ? 'launcher' : 'home'
      if (this.mode === 'launcher') this.refreshApps()
    },
    onMusicTap() {
      this.showToast('音乐控制暂未接入')
    },
    showToast(message) {
      this.toast = message
      if (this.toastTimer !== null && this.toastTimer !== undefined) {
        this.$page.clearTimer(this.toastTimer)
      }
      this.toastTimer = this.$page.setTimeout(() => {
        this.toast = ''
        this.toastTimer = null
      }, 2200)
    },
    async getNative() {
      const module = await import('hyperfile_local_ops')
      return module.default || module
    },
    async readImageDimensions(path) {
      try {
        const native = await this.getNative()
        if (!native || typeof native.readRange !== 'function') return null
        const raw = native.readRange(path, 0, 65536)
        const value = raw && typeof raw.then === 'function' ? await raw : raw
        const bytes = toByteArray(value)
        if (!bytes || bytes.length < 24) return null
        return parsePngSize(bytes) || parseJpegSize(bytes)
      } catch (e) {
        return null
      }
    },
    async loadWallpaper() {
      const generation = ++this.wallpaperGeneration
      let configured = ''
      try {
        const raw = await fs.readFile(WALLPAPER_CONFIG_FILE)
        const config = JSON.parse(String(raw || '{}'))
        if (config && typeof config.wallpaper === 'string') configured = config.wallpaper
      } catch (e) {
        configured = ''
      }
      if (generation !== this.wallpaperGeneration) return
      if (configured) {
        try {
          const stat = await fs.stat(configured)
          if (generation !== this.wallpaperGeneration) return
          if (!stat || isDirectory(stat)) configured = ''
        } catch (e) {
          configured = ''
        }
      }
      if (!configured) {
        this.applyDefaultWallpaper()
        return
      }
      const dims = await this.readImageDimensions(configured)
      if (generation !== this.wallpaperGeneration) return
      this.wallpaperPath = configured
      this.wallpaperUseCustom = true
      this.wallpaperDims = dims || DEFAULT_DIMENSIONS
      this.wallpaperMode = 'uri'
      this.wallpaperSource = configured.startsWith('file://') ? configured : 'file://' + configured
    },
    applyDefaultWallpaper() {
      this.wallpaperPath = ''
      this.wallpaperUseCustom = false
      this.wallpaperMode = 'asset'
      this.wallpaperDims = { width: DEFAULT_DIMENSIONS.width, height: DEFAULT_DIMENSIONS.height }
      this.wallpaperSource = DEFAULT_WALLPAPER
    },
    onWallpaperLoad() {
      // 图片正常显示，无需处理
    },
    onWallpaperError() {
      if (this.wallpaperUseCustom && this.wallpaperMode === 'uri') {
        this.wallpaperMode = 'path'
        this.wallpaperSource = this.wallpaperPath
        return
      }
      this.applyDefaultWallpaper()
    },
    async refreshApps() {
      const generation = ++this.appsGeneration
      try {
        const native = await this.getNative()
        const result = await native.listApps()
        if (generation !== this.appsGeneration) return
        const list = result && Array.isArray(result.apps) ? result.apps : []
        this.apps = list.filter((app) => app && app.appid && app.appid !== OWN_APP_ID)
        this.appsError = ''
      } catch (e) {
        if (generation !== this.appsGeneration) return
        this.apps = []
        this.appsError = e && e.message ? e.message : String(e)
      }
    },
    async launchApp(app) {
      if (!app || !app.appid) return
      try {
        const native = await this.getNative()
        await native.startApp(app.appid)
        this.showToast('正在启动：' + (app.name || app.appid))
      } catch (e) {
        this.showToast('启动失败：' + (e && e.message ? e.message : e))
      }
    }
  }
}
</script>

<style lang="less">
.stage-page {
  width: 100%;
  height: 100%;
  flex-direction: row;
  background-color: #000000;
  border-radius: 20px;
  overflow: hidden;
}
.stage-main {
  width: 710px;
  height: 254px;
  position: relative;
  flex-direction: column;
  flex-shrink: 0;
}
.wallpaper-clip {
  position: absolute;
  left: 0;
  top: 0;
  width: 710px;
  height: 254px;
  border-radius: 20px;
  overflow: hidden;
  background-color: #000000;
}
.wallpaper-image {
  position: absolute;
  left: 0;
  top: 0;
  width: 710px;
  height: 444px;
}
.glass-layer {
  position: absolute;
  left: 0;
  top: 0;
  width: 710px;
  height: 254px;
  border-radius: 20px;
  background-color: rgba(255, 255, 255, 0.1);
  border-width: 1px;
  border-color: rgba(255, 255, 255, 0.18);
}
.dim-layer {
  position: absolute;
  left: 0;
  top: 0;
  width: 710px;
  height: 254px;
  border-radius: 20px;
  background-color: rgba(0, 0, 0, 0.4);
}
.home-layer {
  position: absolute;
  left: 0;
  top: 0;
  width: 710px;
  height: 254px;
}
.clock-group {
  position: absolute;
  left: 13px;
  top: 22px;
  width: 179px;
  height: 153px;
}
.clock-time {
  position: absolute;
  left: 0;
  top: 0;
  width: 179px;
  height: 93px;
  color: #FFFFFF;
  font-size: 70px;
  font-weight: bold;
  line-height: 84px;
}
.clock-weekday-en {
  position: absolute;
  left: 0;
  top: 73px;
  width: 89px;
  height: 80px;
  color: #FFFFFF;
  font-size: 60px;
  font-weight: normal;
  line-height: 72px;
}
.clock-weekday-cn {
  position: absolute;
  left: 91px;
  top: 105px;
  width: 60px;
  height: 40px;
  color: rgba(255, 255, 255, 0.9);
  font-size: 30px;
  font-weight: bold;
  line-height: 38px;
}
.music-capsule {
  position: absolute;
  left: 13px;
  top: 175px;
  width: 120px;
  height: 40px;
  padding-left: 10px;
  padding-right: 10px;
  flex-direction: row;
  align-items: center;
  border-radius: 99px;
  background-color: rgba(0, 0, 0, 0.8);
  border-width: 1px;
  border-color: rgba(255, 255, 255, 0.6);
}
.music-icon {
  width: 24px;
  height: 24px;
  object-fit: contain;
  flex-shrink: 0;
}
.music-title {
  margin-left: 5px;
  color: #FFFFFF;
  font-size: 15px;
  font-weight: bold;
}
.launcher-layer {
  position: absolute;
  left: 0;
  top: 0;
  width: 710px;
  height: 254px;
  padding: 15px;
  flex-direction: column;
}
.launcher-title {
  width: 680px;
  height: 42px;
  color: #FFFFFF;
  font-size: 30px;
  font-weight: bold;
  line-height: 42px;
}
.launcher-scroll {
  width: 680px;
  height: 172px;
  margin-top: 10px;
  flex-direction: column;
}
.launcher-rows {
  width: 680px;
  flex-direction: column;
}
.launcher-row {
  width: 680px;
  height: 80px;
  margin-bottom: 10px;
  flex-direction: row;
}
.launcher-card {
  width: 220px;
  height: 80px;
  margin-right: 10px;
  padding: 10px 15px;
  flex-direction: row;
  align-items: center;
  border-radius: 20px;
  background-color: rgba(0, 0, 0, 0.2);
}
.launcher-icon-box {
  width: 65px;
  height: 65px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.launcher-app-icon {
  width: 44px;
  height: 44px;
  object-fit: contain;
}
.launcher-app-name {
  width: 115px;
  margin-left: 10px;
  color: #FFFFFF;
  font-size: 20px;
  font-weight: bold;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.launcher-empty {
  margin-top: 12px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 18px;
}
.stage-toast {
  position: absolute;
  left: 180px;
  top: 202px;
  width: 350px;
  padding: 6px 12px;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  border-radius: 16px;
  background-color: rgba(0, 0, 0, 0.8);
}
.toast-label {
  color: #FFFFFF;
  font-size: 14px;
}
.stage-side {
  width: 90px;
  height: 254px;
  padding: 10px;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
}
.side-primary {
  width: 70px;
  height: 70px;
  border-radius: 35px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background-color: rgba(255, 255, 255, 0.15);
  border-width: 1px;
  border-color: rgba(255, 255, 255, 0.18);
  flex-shrink: 0;
}
.side-ring-outer {
  width: 45px;
  height: 45px;
  border-radius: 23px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background-color: rgba(255, 255, 255, 0.9);
}
.side-ring-inner {
  width: 33px;
  height: 33px;
  border-radius: 17px;
  background-color: #262626;
}
.side-pill {
  width: 70px;
  flex: 1;
  margin-top: 10px;
  border-radius: 35px;
  background-color: rgba(255, 255, 255, 0.15);
  border-width: 1px;
  border-color: rgba(255, 255, 255, 0.18);
}
.desktop-text {
  font-family: "MiSans", "Mi Sans", sans-serif;
}
</style>
