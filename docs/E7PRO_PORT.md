# HyperApps → 有道听力宝 E7 Pro 移植记录

目标平台是**有道听力宝 E7 Pro**，与现有 X5/X7 目标在 C 库、ABI、显示与解码能力上全
部不同。本文记录 2026-12-21 通过 adb root 实测得到的约束，以及据此确定的移植方案。
所有硬件结论均来自实测证据，未实测的项显式标注为待验。

## 1. 平台约束（实测）

| 项 | E7 Pro | 现有 X5 目标 | 影响 |
| --- | --- | --- | --- |
| SoC | Rockchip RV1106G，单核 Cortex-A7 @1.6GHz | 见 README | 无多核可用 |
| C 库 | **uClibc-ng 1.0.43（NPTL）** | glibc 2.23 | **native 库必须重编** |
| loader | `/lib/ld-uClibc.so.0` | `ld-linux-armhf.so.3` | 设备无 glibc loader |
| ABI | ELF32 / ARM / `e_flags=0x05000400`（ABI v5 + 硬浮点） | 同硬浮点 | 三元组 `arm-linux-uclibcgnueabihf` |
| 屏幕 | 480×640 **16bpp**，`stride=960`，`rotate=0` | 800×254 逻辑横屏，32bpp | 页面几何与像素格式都要改 |
| 双缓冲 | **无**（`virtual_size` 等于可见尺寸） | `yres_virtual=1600` 支持 fb pan | player.c 的 pan 切换路径失效 |
| 内存 | 191 MB 总，可用约 52 MB | 更大 | 帧队列必须限深 |
| 硬解 | **无 VDEC** | 无 | 只能软解，见 §3 |
| RGA | `/dev/rga` + `librga.so`（`RkRgaBlit` 等） | 无 | 可用于缩放/格式转换（待验） |
| 音频 | ALSA card0 + `libasound.so.2` + `libtinyalsa.so.2`；**无 `aplay`** | 依赖 `aplay` | player.c 的 aplay 管道需替换 |
| ffmpeg | 4.4.1，**`--enable-alsa --enable-outdevs`**，自带 `alsa`/`fbdev` 输出 | `--disable-outdevs` | 可直接 `ffmpeg -f alsa`，不必自写贴屏 |
| 宿主 | `/oem/YoudaoDictPen/output/SoundRecord`，固件 4.9.6，型号串 `YDLE7P` | — | — |
| 安装 | `/usr/bin/miniapp_cli install/uninstall/start/capture` | 同 | 可直接复用 |

### 关于 glibc 库的判定

仓库 `libs/*.so`（`libjsapi_fs.so`、`libjsapi_hyperfile_local_ops.so`、
`libhyperfile-httpd.so` 等）依赖 `libc.so.6` / `ld-linux-armhf.so.3`，而设备 `/lib` 只
有 `libc.so.0`、`libc.so.1`、`ld-uClibc.so.*`。**现有全部预编译 native 在本机加载不
了**，移植第一步就是换工具链重编。

### 关于 zig

本机 zig 0.17.1 的 `zig targets` 只输出 musl / none / wasi，**不含 uClibc 目标**。
因此 `tools/build-httpd.sh` 现有的 `zig cc -target arm-linux-gnueabihf.2.23` 路线在
E7 Pro 上不可复用，需改用 Bootlin 预编译工具链（glibc / musl / uClibc-ng 三套 libc
均提供）：

    https://toolchains.bootlin.com  →  aarch32 / armv7-eabihf / uClibc-ng

该工具链可直接在 GitHub Actions 的 ubuntu runner 上下载解压，不需要本机环境。

## 2. 已排除的路线

- **USB 描述符**：`adb devices` 报 `occam / Nexus_4 / mako`，是 gadget 默认值，与真实
  平台无关，不可据此判定。
- **gstreamer**：`/usr/bin/video_play_by_gst.sh` 存在，但 `gst-launch-1.0` 与
  gstreamer 库都不在设备上，该脚本是死代码。
- **weston / Wayland**：无 weston 进程与 socket，Falcon 宿主日志显示
  `FBNativeWindow` 直接写 fb0。
- **ffmpeg 的 v4l2m2m 解码器**：`ffmpeg -codecs` 会打印 `h264_v4l2m2m` /
  `hevc_v4l2m2m`，但这只是编译期开关；设备
  `/dev/video0..20` 全部是 `rkisp_*` / `rkcif_*` 采集节点，无任何 m2m 解码节点，
  也没有 `/dev/mpp_service`、`/dev/vpu_service`、`/dev/iep`。运行时必然失败，
  **不可当作硬解可用**。

## 3. 视频播放方案

RV1106 多媒体单元只有 VEPU 编码器、ISP、JPEG 与 RGA 2D，**没有视频解码器**，硬件层
面无法补齐（官方规格页仅列编码器一项；厂商自建 `SoundPlayer` 同样链接
`libavcodec` + `libtinyalsa`，即纯软解）。

采用分阶段方案：

1. **C：离线预转码** — 入库/导入时压到 480×360 H.264 Baseline、15–20fps、
   400–600 kbps，把实时解码负载降到单核 A7 可承受范围。改动集中在构建与导入流程。
2. **A：加深领先解码缓冲** — 现有 `native/player.c` 的帧队列由"数帧"提到"数秒"，
   播放线程只按 PTS 送屏。RGB565 帧在 480×270 下每帧 253 KB，按可用内存的 1/3 预算
   可缓存约 68 帧（≈2.3 s）。解决抖动而非吞吐。
3. **B：预解码成帧序列**（待 C+A 实测后决定是否上）— 播放前把视频完整解码为
   RGB565 裸帧落盘 `/userdisk`（54 GB），播放时只做顺序读 + memcpy。因
   `stride=960 = 480×2`，帧文件与 fb0 内存布局**字节级一致**，无需 `sws_scale`，
   可稳定满帧，并额外获得倒放、逐帧步进、任意倍速。代价约 445 MB/分钟（480×270@30）。
   变体：预解码 NV12 + RGA 转 RGB565，体积降 25%，但 RV1106 RGA2 的
   YUV420→RGB565 组合**尚未实测**。

## 4. 待真机验证清单

- [ ] 单核 A7 软解 480×360 H.264 的持续帧率（决定是否需要 B）
- [ ] `modetest -c` 查 DRM plane 数量与是否支持 NV12（决定能否绕开 fb0 争用）
- [ ] RGA2 是否支持 YUV420→RGB565 组合
- [ ] 无 fb pan 双缓冲下的送屏撕裂表现
- [ ] `ffmpeg -f alsa` 与 `libtinyalsa` 的实际出声与时钟稳定性（设备无 aplay）
- [ ] uClibc-ng 重编后 native 模块能否被宿主加载（静态导入缺失会导致启动失败）
- [ ] 竖屏 480×640 下 viewport 与页面树旋转、触控坐标不二次旋转
- [ ] 同名应用覆盖安装后旧 native 是否仍驻留进程

## 5. 构建与交付约定

- 不改动本机环境，全部编译交给 GitHub Actions；分支基线为 `feature/hyperapps-runtime`。
- uClibc 目标使用独立构建目录与依赖缓存，**禁止与 glibc 的 armv7 产物共用输出**
  （两者 ABI 与符号都不兼容）。
- 每个 `.so` 产物入库前自检：ELF 类别/机器、`Tag_ABI_VFP_args: VFP registers`、
  `custom_init_jsapis` 导出存在、`NEEDED` 中不得出现 `libc.so.6` /
  `ld-linux-armhf.so.3` / `libpthread.so.0`。
- 移植期使用独立诊断 AppID，不占用正式 `8026111800000002`。
