# E7 Pro 移植 · 实施进度（分支 feature/e7pro-port）

基线：`feature/hyperapps-runtime` @ `9c4b145`。设备已断开，本文件记录的是**离线改动**，
真机项一律待验。

## 已完成

### native/player.c（机型化，编译已通过）
`-DPLAYER_DEVICE=1` = E7 Pro，默认 `0` = X5（行为不变）。检查命令：
`zig cc -target x86_64-linux-gnu -c -DPLAYER_DEVICE={0,1} -Inative native/player.c`（均无输出＝通过），
交叉 `-target arm-linux-gnueabihf.2.23 -DPLAYER_DEVICE=1` 亦通过。

常量块（约 179 行）：`FB_REQUIRE_BPP/_STR`、`FB_BYTES_PER_PIXEL`、`FB_VIDFMT`、
`DECODER_THREADS`、`AUDIO_BACKEND_ALSA`、`VIDEO_PIPE_WANT`（E7Pro 8MB / X5 20MB）、
`AUDIO_OUT_PATH`。
改动点：fb 位深校验、`fb_blit` 行偏移与拷贝长度、滤镜链（E7Pro 用
`scale/pad,format=rgb565le`，**去掉 transpose/hflip/vflip**，`buffers` 恒 1 → 单块写入）、
两处帧缓冲 malloc、视频 pipe 容量与诊断日志、两处 `-threads`、
`spawn_aplay()` 新增 `#if AUDIO_BACKEND_ALSA` 分支（ffmpeg 读 `-i -` 的 s16le →
`-f alsa`，**保留 `-nostdin`** 防抢 fd0，不用 `/dev/fd/0`）、
`probe_alsa_buffer()` 名义 0.5s 回退、`js_info()` 输出 `audioBackend` 且 `aplay` 字段改指
`AUDIO_OUT_PATH`（字段名保留，前端在读）、fb 失败文案用 `FB_REQUIRE_BPP_STR`。

### 新增文件
- `tools/build-e7pro.sh`：Bootlin `armv7-eabihf--uclibc--stable-2024.05-1`（`.tar.xz`，
  `TOOLCHAIN_NAME`/`TOOLCHAIN_DIR`/`CACHE_DIR` 可覆盖），gcc 前缀用 `find bin -name '*-gcc'`
  探测；编译 6 个产物（httpd、updater、http controller、local_ops、epub、player `-DPLAYER_DEVICE=1`）；
  自检 Machine=ARM + `Tag_ABI_VFP_args` + NEEDED 无 `libc.so.6`/`ld-linux` + `custom_init_jsapis`；
  装入 `libs/` 根并 **`rm -f libs/libjsapi_fs.so`**（glibc 版会遮蔽内置 fs，仓库无源码可重编）。
- `.github/workflows/e7pro.yml`：仅 `feature/e7pro-port` + `workflow_dispatch`；Node 16、
  `aiot-vue-cli@1.0.32`、缓存 `.toolchain-cache`、跑 build-e7pro.sh、写 BuildInfo（含
  **`target: 'e7pro'`**）、`npm run check`、`build:prod`、artifact `hyperfile-amr-e7pro`、
  rolling release tag `E7PRO-CHANNEL`。
- `src/compat/device-profile.js`：`DEVICE_PROFILES.e7pro`（logical 480×640、
  viewPortWidth 480、uiRotation 0、media 能力）、`getDeviceProfile()`、`pageStyles()`、
  `logicalScreenEvent()`。**不用** haasui 的 `profileFromFalconConfig`——其"宽<高⇒横屏"启发式
  会把 E7 Pro 误判成 uiRotation=270，且 `readConfiguration` 需宿主适配层（设备无此入口）。
- `docs/E7PRO_PORT.md`：平台约束、已排除路线、C/A/B 视频方案、待验清单。

### 已改文件
- `.github/workflows/build.yml`：`app-build` 加 `if: github.ref != 'refs/heads/feature/e7pro-port'`。
- `src/pages/video-player/video-player.vue`：`VIDEO_FB_RECT_LANDSCAPE` +
  `resolveVideoRect(info)`（fb 宽<高 → transpose 0、满宽、16:9 高、留 120px 控制区）+
  data `fbRect` + `applyDeviceGeometry()`（竖向机型 fps 上限 18）+ `openPlayer` 用 `this.fbRect`。
  `<script>` 块已用 node 校验可解析。
- `src/app.js`：`onLaunch` 读 `BuildInfo.target` → `getDeviceProfile()` →
  `this.setViewPort(layout.viewPortWidth)`（try/catch + typeof 守卫），并挂
  `globalThis.$deviceProfile`。X5 构建无 target 字段 → 完全 inert。

### 本轮几何收尾
- `package.json` 新增 `"build:native:e7pro": "bash tools/build-e7pro.sh"`。
- 删除草稿 `src/device-profiles.e7pro.js`（已被 `src/compat/device-profile.js` 取代）。
- `.gitignore` 新增 `native/dist-e7pro/`、`.toolchain-cache/`。
- `src/compat/device-profile.js` 新增 `textGeometry(profile)`：文本区尺寸由画像宽高按
  readex-nt 原公式推导（`800-68-76-32=624`、`254-24=230`，两值与原常量逐字吻合，
  故只需换屏幕尺寸）。E7 Pro 得 304×616，X5 无画像 → 回落 624×230。
- `src/pages/reader/reader.vue`：`TEXT_WIDTH/TEXT_HEIGHT` 常量删除，改为
  `readerTextGeometry()` + computed `linesPerPage/unitsPerLine` 取用。
- `src/utils/Bookshelf.js`：同步改用 `textGeometry()`，保证入架分页与阅读同尺寸
  （否则页码/进度错位）。
- `README.md`：新增"听力宝 E7 Pro 移植"段（uClibc、16bpp 无双缓冲、无 aplay、
  无 VDEC、构建入口、真机待验声明）。

## 待做
1. **桌面页竖屏重排（需真机）**：`desktop.vue` 是整页横屏条带设计 ——
   `VIEW_WIDTH=710`/`VIEW_HEIGHT=254` 之外，CSS 有 8 处 `710px×254px` 绝对定位层
   （`.stage-main/.wallpaper-clip/.glass-layer/.dim-layer/.home-layer/…`）与内部
   十余处基于该条带的坐标。换成竖屏不是改常量，而是重排整页；无设备盲改必然回归。
   接回设备后按 480×640 重做（建议：条带改为满宽 480 × 约 480 的竖向卡片）。
2. `npm run check` 在 CI 上是否因 `libs/libjsapi_fs.so` 缺失报错，首轮 Actions 验证。
3. 正式交付前确定 AppID 策略：沿用 `8026111800000002`（保数据、幂等升级）还是
   移植期用独立诊断 AppID（见 E7PRO_PORT.md §5），二者需二选一。
4. 真机待验（见 E7PRO_PORT.md §4）：软解帧率、`ffmpeg -f alsa` 出声与时钟、
   uClibc 产物能否被宿主加载、`import('fs')` 是否命中内置模块、触控坐标不二次旋转、
   覆盖安装后旧 native 是否驻留。
