import { BasePage } from './base-page.js'
import BuildInfo from './utils/BuildInfo.js'
import { getDeviceProfile } from './compat/device-profile.js'

class App extends $falcon.App {
  constructor() {
    super()
  }

  onLaunch(options) {
    super.onLaunch(options)
    // 视口只在 e7pro 构建里覆盖：CI 的 e7pro.yml 会把 target 写进 src/utils/BuildInfo.js，
    // X5 那条链路（build.yml）不写 target，所以这段对现有目标完全 inert。
    // E7 Pro 物理屏 480×640 竖向，沿用横屏机型推导出的视口会导致页面被裁。
    const profile = getDeviceProfile(BuildInfo && BuildInfo.target)
    if (profile) {
      globalThis.$deviceProfile = profile
      try {
        if (typeof this.setViewPort === 'function') {
          this.setViewPort(profile.layout.viewPortWidth)
        } else {
          console.log('[compat] setViewPort unavailable, using host default')
        }
      } catch (err) {
        console.log('[compat] setViewPort failed:', err)
      }
      console.log('[compat] profile=' + profile.id + ' viewport=' + profile.layout.viewPortWidth)
    }
    $falcon.useDefaultBasePageClass(BasePage)
  }

  onShow() {
    super.onShow()
  }

  onHide() {
    super.onHide()
  }

  onDestroy() {
    super.onDestroy()
  }
}

export default App

// 与 doge-reader / readex-nt 保持一致：为 Falcon/QuickJS 页面运行环境补齐基础全局对象。
// 第三方组件会碰 window/process，缺了会 ReferenceError 炸掉整个页面链。
try {
  if (typeof globalThis.window === 'undefined') {
    globalThis.window = {
      requestAnimationFrame: (fn) => setTimeout(fn, 16),
      cancelAnimationFrame: (token) => clearTimeout(token)
    }
  }
} catch (err) {
  console.log('window shim skip:', err)
}

try {
  if (typeof globalThis.process === 'undefined') {
    globalThis.process = {
      env: {
        NODE_ENV: 'production'
      }
    }
  }
} catch (err) {
  console.log('process shim skip:', err)
}
