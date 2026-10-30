# P0 技术验证结果

## A3 Vite 虚拟模块接入与字体核对

### 交付内容

- 新增 `scripts/yuna-scope/plugin.ts`：提供 `virtual:yuna-scope.css` 虚拟模块，读取 8 个 yuna 源样式（`index`、`tokens`、`theme-dark`、`theme-light`、`motion`、`mac-codex`、`terminal-window`、`appended`），逐个经 `transformCss` 改写为 `.yuna-scope` 作用域后拼接返回。
- `vite.config.ts` 以 `yunaScopePlugin()` 作为首个插件注册，dev 与 build 均启用。
- `src/renderer/index.tsx` 在 `./index.css` 之后引入 Inter 400/500/600/700 与虚拟模块。
- 新增 `scripts/yuna-scope/__tests__/plugin.test.ts`，覆盖 id 解析、产物内容、缓存、根级重置剥离与入口静态断言。

### 字体核对结论

`@fontsource/inter@^5.3.0` 已在依赖中，主应用入口此前未引入；本次补齐 4 个字重引入后，无需新增依赖或样式文件。

### 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm jest scripts/yuna-scope --runInBand` | 通过（4 个测试套件 / 39 个用例） |
| `pnpm exec eslint --no-ignore scripts/yuna-scope --ext .ts` | 通过（无输出） |
| `pnpm exec tsc --noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution bundler --esModuleInterop scripts/yuna-scope/plugin.ts` | 通过（无输出） |
| `node scripts/typecheck-split.mjs` | 通过（main 与 renderer 两个类型单元均无报错） |

### HMR 行为

插件在 `configureServer` 中显式将 8 个源文件所在目录加入 watcher；命中 `.css` 变化时清空进程内缓存、使虚拟模块图节点失效，并发送 `full-reload` 作为保底刷新。源样式未被模块图直接引用，无法稳定定位到具体模块实例，因此采用整页刷新。

### 遗留风险

- 本任务仅完成静态与单测验证，真实 dev 注入与 HMR 效果留待 A4 在应用内确认。
- 源样式目录内新增其它 `.css` 也会触发整页刷新（当前仅改写 8 个固定文件，新增文件不进入产物）。

## A4 面板挂载 PoC 与 CDP 验收

环境：`pnpm start:debug:ide`（CDP 9223）。`start:debug:ide` 只创建 IDE 窗口，抽屉宿主为终端集成独立窗口；经 preload API `terminalIntegration.openWindow` 打开后按 URL（`index.html?...terminalIntegrationRoute`）定位。验收全程未改产品源码，未提交 git。

### 通过项

- **无 Provider/I18n 运行时报错**：Runtime/Log 全流程 0 error / 0 exception，仅有 vite debug、React DevTools、`motion()` 弃用、React Router future flag 等已知噪声。
- **作用域挂载与注入**：`.yuna-scope` 数量 1；运行时 `<style>` 中 `.yuna-scope` 选择器出现 6362 次；根元素 `data-ui-style="mac-codex"`、`data-color-scheme="light"`。
- **`:root` 零泄漏**：`html` 上 yuna 变量（`--void-bg-0`、`--void-fg-0` 等）全为空，变量仅存在于 `.yuna-scope` 内。
- **宿主观感零污染**：点击前后 `html`/`body`/`#terminalIntegrationApp`/标题栏按钮/`.xterm` 的 font-family、font-size、margin、background、color 抽样值完全一致。
- **发送与气泡**：`Input.insertText('你好')` 后发送可用，用户气泡 1 个；0~7.5s 每 500ms 采样 assistant 槽位恒为 1，无重复空气泡。
- **会话与宽度记忆**：新建会话清空消息并显示快捷操作；切换历史会话恢复消息；拖拽 359→479px 后 `terminal-ai-drawer-width=480`，重载后宽度恢复 479px。

### 失败 / 受限项

- **真实流式生成不可验证**：环境模型密钥无效，上游返回 HTTP 401（`AI_NoOutputGeneratedError`），生成约 1.3s 内失败，无法观察真实 token 流。
- **失败态留空 assistant 气泡**：失败后仅渲染空的 `.ref-md-root`（`padding-bottom:371px`），无错误提示或重试入口。
- **浅色面板与暗色抽屉壳混叠**：抽屉壳为固定 `#20242d`，面板为 light 方案且 surface 半透明；截图像素采样显示面板消息区出现大块暗色（rgb(32,36,45)），与白色用户气泡/composer 混排，存在可读性风险。
- **HMR 未验证**：受「不改产品源码」约束，未触发 yuna 源样式修改。
- 截图：`.superpowers/sdd/2026-10-26-ai-yuna-replacement/a4-{before-open,drawer-open,generating,final,new-session}.png`。

### 4 条 host `.ant-*` 冲突结论

| 冲突 | 实测表现 | 建议 |
| --- | --- | --- |
| `.ant-modal-root` | 运行时规则为 `.yuna-scope .ref-settings-backdrop .ant-modal-root`；探针命中 0 条 scoped 规则 | 接受 |
| `.ant-modal-mask` | 规则为 `.yuna-scope .ref-settings-backdrop .ant-modal-mask` 与 `.yuna-scope .ref-uterm-root .ant-modal-mask`；宿主探针 0 命中 | 接受 |
| `.ant-modal-wrap` | 规则为 `.yuna-scope .ref-settings-backdrop .ant-modal-wrap`；宿主探针 0 命中 | 接受 |
| `.ant-btn-primary` | 规则为 `.yuna-scope .ref-uterm-root .ant-modal-footer .ant-btn-primary.ant-btn-dangerous`；宿主探针 0 命中 | 接受 |

补充实测：运行时未加前缀的 `.ant-modal-root .ant-modal-mask/.ant-modal-wrap` 来自宿主自身 `src/renderer/index.css:269`，非 yuna 产物；antd 弹层（会话下拉）portal 到 `body`，`closest('.yuna-scope')=false`，作用域样式无法命中，当前依赖宿主与面板同为 light 方案保持一致。结论：**4 条均接受、无需覆盖**，但需保证面板方案与宿主 `ConfigProvider` 主题一致（否则弹层会与面板脱节）；面板内建议提供同方案 `ConfigProvider` 与指向作用域根的 `getPopupContainer`。

### 后续建议

1. 终端宿主固定暗色方案挂载面板，或让抽屉壳背景取面板方案背景色，消除半透明 surface 透出暗底。
2. 失败态映射到气泡（错误文案 + 重试），空 assistant 不渲染占位高度。
3. 面板内 antd 弹层收敛到 `.yuna-scope` 容器。
4. 补齐可用模型密钥后复跑真实流式与「生成中」气泡验收。
