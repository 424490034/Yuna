# 六期 WS-MD 第二批（MD4~MD7）验收证据

- 日期：2026-11-18
- 分支：`port/omp-w14-md`
- 基线提交：`40a07ea41`
- 覆盖：MD4 HTML/EPUB 导出、MD5 image-gen 落盘、MD6 会话片段/artifact、MD7 媒体/文档验收

## 1. 审计结论（先审计、避免重复实现）

- MD1~MD3 已合并：PDF 页图/文本、archive 成员读取、DOCX/XLSX/PPTX 抽取均已存在；本批未重复实现。
- AG4 已合并：文件头格式识别（PNG/JPEG/GIF/WebP/HEIC/HEIF/AVIF/PDF）、HEIF 外部解码与 `read`/`view_image` 接线均已存在；本批未重复实现。
- 既有能力：
  - HTML 导出已有流式写出、子会话/附件收集与体积预算；
  - `sessionClipCore` 已有片段装配/脱敏/有效期，`/share` 已写入本地片段文件；
  - artifact 已有文件定位、内存产物存储与 `artifact://` 回读；
  - `generate_image` 已有模型门控、尺寸参数与错误提示。
- 本批真实缺口：
  - HTML/EPUB 缺少导出后格式回读；EPUB 无分章目录、无附件资源内联、无体积上限；
  - 生成图片只返回 URL，未落盘；落盘格式仍可能受扩展名影响；
  - 片段没有来源锚点与定位地址，索引缺失时无法按编号定位，文件写入失败没有内存兜底；
  - 缺少 PDF/Office/图片/归档/导出的真实文件验收。

## 2. MD4：HTML/EPUB 导出

| 场景 | 验收内容 | 结果 |
|---|---|---|
| HTML 回读 | 文档类型、CSP、无脚本/外链、目录锚点存在且唯一、体积不超上限 | 通过 |
| EPUB 回读 | `mimetype` 首条、容器 rootfile、OPF 清单/spine、导航链接均可定位 | 通过 |
| 目录正确 | 130 条消息按 50 条分章生成 3 章，导航链接数 3 且与章节一一对应 | 通过 |
| 资源内联 | 附件 PNG 写入包内 `images/1.png`，章节以相对路径引用 | 通过 |
| 大文档有界 | 60 条 5 万字符消息在 120000 字节上限下产出合法包并含省略说明 | 通过 |
| 落盘校验 | HTML/EPUB 导出后立即回读，校验失败删除半成品 | 通过 |

落点：`ide/docs/{zipMemoryReadCore,htmlVerifyCore,epubReadbackCore,epubExportService,epubBuildCore}.ts`；`chatRpc` 的 `/export epub` 走新服务。

## 3. MD5：image-gen 落盘

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 格式识别 | data URL 声明 JPEG、文件名 `.jpg`，实际 PNG 字节仍识别为 `image/png` 并落盘 `.png` | 通过 |
| 远程生成结果 | 注入下载器后按文件头识别并原子写入 | 通过 |
| 错误明确 | 下载 403、下载超时、未知格式、超限分别返回 `fetch-failed`/`unsupported-format`/`too-large`，不残留临时文件 | 通过 |
| 生成可落盘 | `generate_image` 成功后写入系统临时目录，结果携带本地路径 | 通过 |
| 缩放正确 | 3000×1000 PNG 预处理后长边不超过 2048，宽高比保持 3:1 | 通过 |
| AVIF/HEIC | AVIF `ftyp` 识别为 `image/avif`，落盘扩展名 `.avif` | 通过 |

落点：`ide/chat/{generatedImageStoreCore,generatedImageStoreService}.ts`、`core/tools/builtins/PaintingTool.ts`、`core/tools/painting.ts`。

## 4. MD6：会话片段/artifact

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 片段可定位 | 载荷保留会话 id、消息 id 与下标；`session-clip://<id>` 可往返解析 | 通过 |
| 文件定位 | 落盘后按编号定位并读回；索引缺失/损坏时按文件名前缀恢复 | 通过 |
| 过期处理 | 过期片段读取返回 `expired`，清理同时移除文件与索引项 | 通过 |
| 失败恢复 | 文件写入失败保留内存副本，`/share <定位地址>` 优先读内存 | 通过 |
| 路径可复制 | 成功后复制文件路径并展示定位地址；索引未更新时提示按文件名定位 | 通过 |
| artifact 内存路径 | 既有 `artifact://` 内存产物回读未改动，回归通过 | 通过 |

落点：`ide/docs/{sessionClipCore,sessionClipCommandCore,sessionClipStoreService}.ts`、`chatRpc` 的 `/share`。

## 5. MD7：真实文件验收

验收测试：`src/main/utils/aiRuntime/ide/__tests__/mediaDocumentAcceptance.test.ts`

| 类型 | 真实文件与操作 | 结果 |
|---|---|---|
| PDF | 用 pdf-lib 生成 `sample.pdf`，抽取文本含 `MD7 PDF acceptance`；使用随包 `pdftocairo` 渲染第 1 页，输出以 PNG 签名开头 | 通过 |
| Office | 用导出器生成 `session.docx`/`session.xlsx`/`session.pptx`，再由 `extractOfficeDocument` 真实解析并命中正文 | 通过 |
| 图片 | 用 sharp 生成 1200×800 PNG，命名为 `.bin`；文件头识别为 `image/png`，预处理后尺寸仍为 1200×800 | 通过 |
| 归档 | 生成 `bundle.zip`（`docs/readme.txt`、`data.json`），按 `archive:member` 选择器读取成员正文 | 通过 |
| 导出 | HTML 结构校验通过；EPUB 回读通过并抽取正文；片段写入后按编号读回 | 通过 |

## 6. 验证命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/docs \
  src/main/utils/aiRuntime/ide/__tests__/mediaDocumentAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/sessionClipLocator.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/sessionClipStoreService.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/clipShareCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/generatedImageStoreCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/generatedImageStoreService.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/generatedImageAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/imageFormatCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/heifDecodeCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/heifDecodeService.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/ideNativeToolsImageExtraction.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/ideNativeToolsImageRead.test.ts \
  src/main/utils/aiRuntime/ide/chat/tools/readMedia/__tests__ \
  src/main/utils/aiRuntime/core/tools/__tests__/PaintingTool.persist.test.ts \
  --runInBand --testTimeout=60000
```

结果：37 个测试文件通过；220 条测试通过，1 条跳过。

```bash
pnpm exec eslint <本批改动文件>
pnpm run typecheck
pnpm run rules:check
```

结果：ESLint 无报错；类型检查通过；规则校验通过（规范源完整、依赖放置正确、注释脱敏通过）。

## 7. 外部工具与边界

- `pdftocairo` 随包可用：`node_modules/pdf-poppler/lib/win/poppler-0.51/bin/pdftocairo.exe`；MD7 PDF 页图使用该真实可执行文件。
- 本机 `ffmpeg` 不在 PATH，随包资源未检出：HEIC/HEIF 真实解码路径未在本机执行；既有 AG4 测试已覆盖缺失 ffmpeg 的明确降级提示与注入式解码接线。
- 生成图片远程下载在单测中使用注入下载器验证；真实 provider 的网络下载未在本机发起，避免依赖外部网络与账号。
- 大文档验收覆盖 HTML/EPUB 体积预算与截断提示，未记录真实超大会话的端到端耗时。
- 本批未改动 UI 布局；`/export` 与 `/share` 命令描述已同步 html/epub 与片段定位用法。

## 缺口补齐（port/omp-fix-misc）

- IDE 可达的 MCP generate_image 生成后调用 persistGeneratedImage，成功返回本地路径，失败保留远程 URL。
- HEIC 成功路径：以最小 HEIC 文件头真实落盘为 .heic（generatedImageStoreService.test.ts）。
- 本机仍无 fmpeg：HEIC/HEIF 外部解码实跑保持 skipped；详见 omp-fix-misc-closeout.md §7/§10。
