# 46 - 第八期 edit 与 AST 深挖

> 前置：[43-第八期升级差异清单](./43-第八期升级差异清单.md)、[45-第八期配套工具与资源迁移清单](./45-第八期配套工具与资源迁移清单.md)。
> 范围：edit / hashline / apply_patch / patch / replace / sloppy / magic / ast_grep / ast_edit 的接口级差异与配套迁移。
> 状态：**接口级深挖，暂不开发**。
> 关键前提：本仓 IDE 工具运行在 `@oh-my-pi/pi-coding-agent` **18.20.2** worker bundle 上，升级不是只改本地 TS。

---

## 1. 结论先行

1. 本仓不是“没有 edit/AST”，而是**有一套 18.20.2 的旧原生编辑引擎**，被 `build/ide/dist/ide-tool-worker.js` 与 `pi-natives` 封装。
2. 19.1 的 edit 变化分三层：
   - 原生层：`crates/edit` / `crates/ast` 的新解析、store/session、grammars、fixtures。
   - 工具层：`coding-agent/src/edit/*` 的 magic 模式、设置、prompt、LSP/diff 接线。
   - 协议层：`resolve/reject/propose` 命令化、`local://`、tool commands。
3. 因此迁移顺序应是：**先升级 worker bundle/native，再对齐协议，最后接入 magic 与旧 `xd://` 清理**。
4. `ast_edit` 依赖 `resolve/reject`；在 P8-01 未完成前，edit/AST 无法完整按 19.1 工作。

---

## 2. 上游 19.1 契约

### 2.1 edit 模式

| 模式 | 契约 |
|---|---|
| `hashline`（默认） | `[PATH#TAG]` 快照 + 行号操作；`PUT/CUT/REM/MV`、块锚点、命名寄存器；写入前校验标签/范围/语法 |
| `apply_patch` | `*** Begin Patch` / `Add File` / `Update File` / `Move to` / `Delete File` |
| `patch` | `path` + `edits[{op,rename,diff}]` |
| `replace` | `path` + `old_string` / `new_string` / `replace_all` |
| `sloppy` | 基于现有文本锚点的 Find/Replace/Insert/Cut/Paste；块动作 |
| `magic` | 自然语言段落，辅助模型生成行操作；`edit.magic.model`，否则 `smol` role |

设置：`edit.mode`、`edit.modelVariants`、`edit.magic.model`、`edit.fuzzyMatch`、`edit.fuzzyThreshold`。`edit.mode: none` 移除 edit 并保留 bash。

### 2.2 hashline 关键约束

- 行号是原始快照行号，不随前序 hunk 偏移。
- 每个 section 必须带 `[PATH#TAG]`，TAG 来自最近一次 `read`/`grep`/成功 edit。
- 写入前必须拒绝错误文件标签、过期快照、越界范围、不可解析的块锚点。
- 支持跨 section 的命名寄存器、块替换/剪切/粘贴、Markdown 标题块。
- 保留/省略行、折叠行、未显示行不能被当作“已看见”；写后需要重新 read/tag。
- 19.x 还加入：anchored block actions、拒绝不完整 find、JSDoc 保护、canonical path、错误文件 tag 拒绝、按原文应用 patch。

### 2.3 magic 关键约束

- 每个文件一个 `# path` 段落；同一路径合并。
- 辅助模型返回行操作：`delete`、`replace`、`sub`、`insert`、`move`、`swap`、`indent`/`dedent`。
- 每文件最多 3 次补全，总预算 120 秒；逐文件独立失败，不阻塞其他文件。
- 写入前检查语法与块边界；失败结果带 `[path] not applied: <reason>`。
- 使用 `edit.magic.model`，未配置时 `smol` role；无模型/凭据明确失败。

### 2.4 AST 关键约束

- `crates/ast` 使用 tree-sitter WASM 语法、parse cache、outline/search/block。
- `ast_grep`：结构化搜索，支持多目标、internal URL、grammar 缺失提示。
- `ast_edit`：结构化重写，支持多目标、dry-run 预览、parse error、missing grammar；通过 `resolve/reject` 决定应用/丢弃。
- 需要 `crates/ast` 的 grammar/WASM 资产与 `crates/edit` 的 Lark grammar/prompt 资产。

---

## 3. 本仓现状

### 3.1 运行时

| 项 | 当前值 |
|---|---|
| worker 引擎 | `@oh-my-pi/pi-coding-agent` **18.20.2** |
| native | `@oh-my-pi/pi-natives` **18.20.2** + 平台子包 |
| worker 产物 | `build/ide/dist/ide-tool-worker.js` ≈32.9 MB |
| tab worker | `build/ide/dist/ideTabWorkerEntry.js` ≈18.5 MB |
| 构建 | `scripts/bundle-ide-tool.mjs`：staging install → bun build → natives copy |
| 固定清单 | `build/ide-tool-poc/package.json`、`build/ide/package.json` |

### 3.2 本地包装层

| 文件 | 职责 |
|---|---|
| `ideNativeTools.ts` | 工具入口、hashline 路径/标签剥离、写入后告警、ast_grep/ast_edit 代理 |
| `ideToolWorker.ts` | 旧 OMP worker 入口与 selector（eval/browser/computer/daemon） |
| `ideToolWorkerRuntime/Frames` | worker RPC、动态 describe、staged resolve 队列 |
| `hashlineEditWarningsCore.ts` | 写入前范围/Markdown 结构告警 |
| `inlineSloppyEditCore.ts` | 内联 sloppy 载荷提取/分段 |
| `ideToolLoadModeCore.ts` | `xd://` 设备/工具分层；待 P8-01 替换 |

### 3.3 已具备 / 缺失

| 能力 | 现状 |
|---|---|
| hashline | 旧 bundle 有；本仓有路径/告警包装；缺 19.x 新校验与 fixtures |
| apply_patch / patch / replace / sloppy | 旧 bundle 有；需确认 19.x 行为差异 |
| magic | 旧 bundle 无；本地无实现 |
| ast_grep / ast_edit | 旧 bundle 有；缺 19.x outline/debug、grammar/parse cache、near-miss |
| resolve/reject | 本仓仍是 `xd://resolve`/`xd://reject`；未命令化 |
| local:// 集成 | 仍受 `artifact://` 影响；hashline/read 的本地根需对齐 |
| LSP/diff/审批 | 旧 bundle + 本地 LSP 接线；需随协议升级验证 |

---

## 4. 18.20.2 → 19.1 差异清单

19.x 相对基线的 edit/AST/read 差异约 **201 文件 / +56943 / -122 行**，主要集中在 `crates/edit`、`crates/ast`、`coding-agent/src/edit` 与 `tools/read*`。

| 方向 | 19.x 新增/修正 | 影响 |
|---|---|---|
| magic | 新增 `magic` 模式、`magic-lines`、`magic-view`、模型选择、120s/3 次、逐文件失败 | 需新增工具模式、prompt、模型角色、测试 |
| hashline | 拒绝错误文件 tag、按原文应用、块动作、JSDoc 保护、canonical key、read selector 变化 | 旧 bundle 行为不一致；需升级并回归 |
| AST | `debug.rs`、`outline.rs`、`parse_cache`、grammar/WASM、named file targets | 旧 bundle 缺 outline/debug 与新 grammar |
| 编辑存储 | `EditSession`/`EditStore`、streaming preview、recovery、session chain | 旧 bundle 版本较旧；需 native 重建 |
| 协议 | `resolve/reject/propose/report_issue` 命令化；`help://` 文档主题 | 本仓仍走 `xd://`，P8-01 依赖 |
| 本地根 | `local://N.log` 与 hashline 快照/读取联动 | 与 P8-02 同步 |
| 测试 | 大量 parity fixtures、apply_patch/hashline/sloppy fixtures | 需要搬/对齐测试基线 |

---

## 5. 配套资产

| 资产 | 是否必须 | 说明 |
|---|---|---|
| `crates/edit` | 必须（若源码构建） | 原生编辑引擎、store/session、模式、grammars |
| `crates/ast` | 必须（若源码构建） | tree-sitter/WASM、outline/search/parse cache |
| `pi-natives` 平台 addon | 必须 | edit/ast/computer/shell 共用；版本必须与 worker 对齐 |
| worker bundle | 必须 | 18.20.2 → 19.x 重建；否则 magic/AST 新能力不可用 |
| Lark grammar / prompt | 必须 | hashline/apply_patch/sloppy 的约束解码与提示 |
| AST grammar/WASM | 必须 | ast_grep/ast_edit 的语言覆盖 |
| parity fixtures | 必须 | hashline/patch/replace/sloppy/apply_patch 回归 |
| LSP/diff/审批 | 必须 | 写入后的诊断、预览、审批链 |
| `local://` | 必须 | 文件根、spill、快照路径 |
| 打包资源 | 必须 | `dist/`、`pi-natives-*`、extraResources |

---

## 6. 迁移波次

### Wave E0：基线冻结

- 记录当前 18.20.2 worker 的 handshake/tools 列表、edit 行为、ast 行为。
- 保留当前 worker/native 包作为回滚基线。
- 列出本地包装层依赖的 selector/协议字段。

### Wave E1：worker 升级

- 更新 `build/ide-tool-poc/package.json`、`build/ide/package.json` 到目标版本。
- 重新 `bun install` → `bun build` → copy native addons → handshake。
- 对齐 `ideToolWorker.ts` 的 selector：eval/computer/browser/daemon 入口在 19.x 是否有变化。
- 对齐 `protocol.ts`、worker frames、错误字段。

### Wave E2：edit 模式

- 接入 hashline 新校验、read tag、resolve/reject 命令。
- 接入 apply_patch/patch/replace/sloppy 的 19.x 行为。
- 接入 magic：schema、prompt、`edit.magic.model`/`smol`、120s/3 次、逐文件结果。
- 保持现有 `edit.mode` 默认 hashline；magic 显式选择。

### Wave E3：AST

- 搬/启用 `crates/ast` grammar/WASM、outline/debug、parse cache。
- 对齐 ast_grep/ast_edit 多目标、internal URL、missing grammar、parse error。
- 接入 resolve/reject 预览队列。

### Wave E4：协议收口

- 移除 `xd://resolve/reject` 旧路径，改命令通道。
- 接入 `local://` 快照/spill。
- 更新工具描述、系统提示、help 文档。

---

## 7. 测试矩阵

| 类别 | 用例 |
|---|---|
| hashline | 正确 tag、错误文件 tag、过期 tag、块锚点、命名寄存器、跨文件 move、Markdown 标题块 |
| apply_patch | add/update/move/delete、多个 chunk、缺失上下文、空 patch、Unicode、EOF newline |
| patch/replace | 多 entry、rename、replace_all、fuzzy、失败回滚 |
| sloppy | find/replace/insert/cut/paste、块动作、JSDoc、numeric `||`、嵌套结束 |
| magic | 单/多文件、块替换、删除、移动、重命名、近失操作、语法失败、逐文件失败、模型超时 |
| AST | 多语言 grammar、missing grammar、parse error、outline/debug、多目标、dry-run、resolve/reject |
| 集成 | edit → LSP diagnostics → diff → approval → 历史重放 |
| 兼容 | 旧 `xd://` 只读/迁移、`local://` 快照、Windows 路径、大文件、非 UTF-8 |
| 打包 | 安装包内 worker/native/grammar 版本正确；升级/回滚 |

---

## 8. 风险

1. **worker 版本耦合**：本地 `protocol.ts`/frames 与 18.20.2 强耦合，直接升 19.x 可能 RPC 断裂。
2. **native ABI**：`pi-natives` 必须与 worker 同版本；平台子包缺失会导致 edit/ast 不可用。
3. **grammar 资产**：AST WASM/Lark grammar 未随包会导致 parse/约束解码失败。
4. **magic 模型**：`edit.magic.model`/`smol` 未配置时 magic 不可用，需要明确 UI/错误。
5. **协议依赖**：`resolve/reject` 未命令化前，`ast_edit` 预览无法完整收口。
6. **本地根**：`artifact://` 旧引用与 `local://` 快照混用会破坏 tag/路径校验。
7. **大文件/非 UTF-8**：19.x 新校验更严格；需保留旧行为回退或明确失败。

---

## 9. 验收清单

- [ ] worker bundle 升到目标版本，handshake tools 列表正确。
- [ ] `pi-natives` 当前平台 addon 加载成功，edit/AST 可用。
- [ ] hashline 错误 tag/过期 tag/块锚点/寄存器用例通过。
- [ ] apply_patch/patch/replace/sloppy parity 用例通过。
- [ ] magic 单/多文件、逐文件失败、模型超时用例通过。
- [ ] ast_grep/ast_edit 多语言、missing grammar、parse error、resolve/reject 通过。
- [ ] LSP diagnostics/diff/approval/历史重放通过。
- [ ] `local://` 快照/spill 与旧 `xd://` 迁移路径通过。
- [ ] 安装包内 worker/native/grammar 版本正确，升级/回滚通过。
- [ ] 修改文件 lint/typecheck/rules 全通过；证据归档。

> 下一步：先执行 Wave E0/E1，确认 worker bundle 升级路径；在 worker 未升级前，不建议直接改 `ideNativeTools.ts` 的 hashline/AST 逻辑。四条并行线见 [47-第八期并行深挖汇总](./47-第八期并行深挖汇总.md)。
