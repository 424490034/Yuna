# WS-AG 第二批 AG4~AG6 验收证据

- 日期：2026-11-17
- 分支：`port/omp-w12-ag`
- 基线提交：`7281da430`
- 覆盖：AG4 HEIC/HEIF/AVIF/PDF 图像提取；AG5 Blob TTL/清理/孤儿回收；AG6 图像/Blob 扩展包验收

## 审计结论（先审计、避免重复实现）

- AG1~AG3 已合并：内容寻址 blob 存储、租约续期、provider 文件上传回退、按 provider 图片预算降采样均已存在；本批未重复实现。
- 既有缺口：
  - `viewImageCore` 仅按扩展名白名单放行 png/jpg/gif/webp，`read` 图片分支同样依赖扩展名；
  - HEIC/HEIF/AVIF 无解码链路，ffmpeg 缺失时没有可操作提示；
  - `read` 的 PDF 仅支持整份文本抽取，不支持 `file.pdf:page-N` 单页图像；
  - blob 设置/TTL/store 已存在，但删除会话后没有回收无引用 blob 的入口。
- 既有附件/存储格式保持不变：`blob://<sha256>` 引用、`<sessionsRoot>/blobs/<sha256>` 文件布局、压缩与归档包格式均复用。

## AG4：HEIC/HEIF/AVIF/PDF 图像提取

- 新增文件头识别核心 `imageFormatCore.ts`：PNG/JPEG/GIF/WebP、HEIF ftyp 品牌（heic/heix/heim/heis/hevc/hevx/avif/avis/mif1/msf1）与 PDF `%PDF-` 均按字节识别，不依赖扩展名。
- 新增 HEIF 解码纯核心 `heifDecodeCore.ts` 与服务 `heifDecodeService.ts`：
  - 探测 ffmpeg 版本，低于 8.1 明确提示升级；无编号构建交由实际解码兜底；
  - 单帧有界解码（`-frames:v 1`），JPEG 质量档 3 → 12，两档仍超限返回体积错误；
  - 缺失 ffmpeg 时返回「安装 ffmpeg 8.1+ 或转换为 PNG/JPEG」的可操作提示；
  - 临时目录无论成功失败均清理。
- 新增 PDF 页图核心 `pdfPageCore.ts` 与服务 `pdfPageImageService.ts`：
  - 解析 `file.pdf:page-N` / `file.pdf:pN`，页号限制 1~2000；
  - 一次只渲染一页，`pdftocairo -png -f N -l N -scale-to 2048 -singlefile`，长边与体积均有上限；
  - 渲染器解析顺序：环境变量 → 系统 PATH → 随包 poppler；缺失时明确提示安装 poppler-utils 或另存 PNG。
- 接线：
  - `read`（`ideNativeTools.ts`）读取 1KB 文件头嗅探：位图直接内联；HEIF 解码后经 `preprocessImageForSend` 整形回注；PDF 页选择器经媒体管道返回 `file-data` 多模态结果；
  - `view_image`（`ideChatService.ts`）同步改用文件头识别并接入 HEIF 解码；
  - `readMediaIntegration.ts` 增加 PDF 页图分支，`ideNativeTools` 识别图像类媒体结果并直接返回 content；
  - `package.json` 的 `asarUnpack` 增加 `pdf-poppler`，保证打包后随包 `pdftocairo` 可执行。

## AG5：Blob 保留/TTL/清理

- 新增 `blobGcCore.ts`：收集 `blob://` 与 `blob:sha256:` 引用，按「未引用 + 超出写保护窗口」判定孤儿。
- 新增 `blobGcService.ts`：
  - `collectSessionBlobOrphans` 递归扫描会话 JSONL 与工件文本（跳过 `blobs/` 目录、限制单文件 32MB），删除无引用 blob；
  - 删除前先改名到暂存名并复核 mtime，发现并发续期则放回，避免与写入竞争；
  - `cleanupSessionBlobStore` 先按设置 `agent.blob.ttlHours` 做 TTL 清扫，再回收孤儿；
  - `scheduleSessionBlobCleanup` 限频调度，强制请求在途时排队重跑。
- 接线：
  - `chatRpc` 首次访问会话存储时限频清理历史遗留；
  - `threads:delete` 删除会话文件完成后强制清理；
  - 会话 GC 删除文件后强制清理。
- 设置兼容：沿用 `agent.blob.enabled` / `ttlHours` 与既有设置卡，不改动存储格式与引用协议。

## AG6：验收测试

新增 `imageBlobAcceptance.test.ts`，串起：

- 同内容重复写入去重（同哈希、同文件、`deduped=true`）；
- 租约续期后 TTL 到期判定顺延；
- provider 预算（factory-droid 3.5MB）与发送前整形输出不超限；
- HEIC 文件头不依赖扩展名；
- 删除会话引用后孤儿回收、活跃引用保留。

AG4/AG5 的格式嗅探、HEIF 降级、PDF 页图、TTL、孤儿与删除会话接线由下表中的专项测试覆盖。

## 测试命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/chat/__tests__/imageFormatCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/heifDecodeCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/heifDecodeService.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/ideNativeToolsImageExtraction.test.ts \
  src/main/utils/aiRuntime/ide/chat/ideNativeToolsImageRead.test.ts \
  src/main/utils/aiRuntime/ide/chat/tools/readMedia/__tests__/pdfPageCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/tools/readMedia/__tests__/pdfPageImageService.test.ts \
  src/main/utils/aiRuntime/ide/chat/tools/readMedia/__tests__/readMediaIntegration.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/viewImageCore.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/titleViewCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/blobGcCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/blobGcService.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/blobTtlCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/blobRegistryCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/blobFetchCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/blobBroker/__tests__/store.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/imageBlobAcceptance.test.ts \
  src/main/utils/nodeServer/server/ideAsync/__tests__/threadsDeleteOrder.test.ts \
  src/main/utils/aiRuntime/ide/session/__tests__/sessionPersistTrimCore.test.ts \
  --runInBand --testTimeout=60000
```

结果：19 个测试文件、138 条测试通过。

```bash
pnpm exec eslint <本批改动文件>
pnpm run typecheck
pnpm run rules:check
```

结果：ESLint 无报错；类型检查通过；规则校验通过（规范源完整、依赖放置正确、注释脱敏通过）。

## 外部工具与边界

- 本机 Windows 环境 `ffmpeg` 不在 PATH，随包/引擎目录也未检出：HEIF 真实解码成功路径未在本机执行；缺失 ffmpeg 的降级提示已由单测与 `read` 端到端测试覆盖。
- `pdftocairo` 不在 PATH；本机使用 `node_modules/pdf-poppler/lib/win/poppler-0.51/bin/pdftocairo.exe` 完成真实 PDF 单页渲染（`readMediaIntegration` 与 `ideNativeToolsImageExtraction` 均通过）。
- HEIF 成功解码在端到端测试中通过替换外部工具边界完成，覆盖「解码 → 整形 → 多模态回注」接线；未记录真实相机 HEIC 样张的解码耗时或画质。
- 未做真机/打包态验证：macOS/Linux 随包 poppler 运行、打包后 `app.asar.unpacked` 路径解析、真实 ffmpeg 8.1+ 解码分块 HEIF。上述不影响本批代码与测试交付，已作为后续验证项保留。
- 本批未改动 UI 布局；设置页沿用既有 blob/外置卡片，无新增空白区块或重复字段。
