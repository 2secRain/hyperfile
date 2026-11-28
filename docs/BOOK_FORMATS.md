# 本地电子书格式支持

HyperFile 的本地阅读器通过 `BookFormats.js` 将不同电子书格式转换为统一 UTF-8 文本，再交给现有原生 `hyperfile_local_ops.buildPages()` 分页。分页算法、字号和行距计算不因文件格式而分叉。

## TXT

保持现有文本读取流程。书架缓存保存为 `original.txt` 和分页 chunk。

## UMD

支持文本类 UMD（文件类型标志为 1）：

- 读取 UTF-16LE 元数据、章节偏移和章节标题。
- 解压正文 zlib 数据块。
- 根据章节偏移将目录标题插入正文，供现有分页器生成可跳转目录。
- 漫画类 UMD 暂不支持。

## EPUB

支持标准 ZIP 容器、`container.xml`、OPF manifest/spine，以及 EPUB 3 Navigation 或 NCX 目录：

- 按 spine 顺序提取 XHTML 正文。
- 保留章节顺序和目录标题。
- 清除脚本、样式和标签，转换为适合纯文本分页的段落文本。

当前是纯文本阅读实现，不渲染 EPUB 图片、CSS 布局、字体和复杂排版；加密 ZIP 项和 ZIP64 暂不支持。

## 运行时要求与限制

- EPUB/UMD 二进制读取由 `hyperfile_local_ops.readBinary(path)` 提供，返回 `ArrayBuffer`。
- `tools/build-httpd.sh` 会从 `native/local_ops_plugin.c` 重建该 JSAPI 插件；CI 构建 AMR 时会执行该脚本。
- 单文件读取上限为 64 MiB，单个解压条目上限为 32 MiB，解析后的正文上限为 8 Mi 字符。
- 解析完成后复用原生分页接口；原生接口不可用时保留 JS 分页回退。
- 书架保存解析后的文本和分页缓存，重设字号/行距时不必再次解包原始 EPUB/UMD。
