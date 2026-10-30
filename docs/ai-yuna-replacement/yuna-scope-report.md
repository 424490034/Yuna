# yuna 作用域冲突与泄漏统计报告

> 生成命令：`pnpm exec tsx scripts/yuna-scope/cli.ts`
>
> 回写基线：分支 `vite`，HEAD `77975ae1`。本报告在脚本统计之外，补充 A4 CDP 实测结论与 P1-2a 全量回归结果；未修改生产代码与测试代码。

## 1. 源文件改写统计

| 文件 | 行数 | 选择器总数 | 已加前缀 | 已丢弃 | :root 改写 |
| --- | --- | --- | --- | --- | --- |
| index.css | 33360 | 4622 | 4473 | 5 | 126 |
| tokens.css | 49 | 1 | 0 | 0 | 1 |
| theme-dark.css | 92 | 2 | 0 | 0 | 2 |
| theme-light.css | 106 | 1 | 0 | 0 | 1 |
| motion.css | 53 | 7 | 6 | 0 | 1 |
| mac-codex.css | 3878 | 996 | 0 | 0 | 996 |
| terminal-window.css | 4900 | 716 | 715 | 0 | 1 |
| appended.css | 173 | 24 | 24 | 0 | 0 |

## 2. 出站泄漏（findLeaks）

共 0 条。

无泄漏。

### 2.1 A4 CDP 实测回写

- 运行时 `.yuna-scope` 根节点数量为 1；运行时 `<style>` 中 `.yuna-scope` 选择器出现 6362 次。
- 宿主 `html` 上的 yuna 变量（`--void-bg-0`、`--void-fg-0` 等）全为空，变量仅存在于 `.yuna-scope` 内，`:root` 零泄漏。
- 点击前后 `html` / `body` / `#terminalIntegrationApp` / 标题栏按钮 / `.xterm` 的 font-family、font-size、margin、background、color 抽样值完全一致，宿主观感零污染。

结论：脚本口径 0 条出站泄漏与 A4 实测一致，出站方向无泄漏。

## 3. 入站污染（findConflicts）

共 6 条（host 4 条，tailwind 2 条）。

### 3.1 宿主全局（source=host，前 50 条）

| # | selector |
| --- | --- |
| 1 | `.ant-modal-root` |
| 2 | `.ant-modal-mask` |
| 3 | `.ant-modal-wrap` |
| 4 | `.ant-btn-primary` |

### 3.2 工具类（source=tailwind，前 50 条）

> 说明：tailwind 组为候选级提示，来源为字符串字面量启发式提取，不构成确定性污染结论。

| # | selector |
| --- | --- |
| 1 | `.active` |
| 2 | `.bubble` |

### 3.3 A4 实测与评审结论

| 冲突 | A4 实测表现 | 评审结论 | 理由 |
| --- | --- | --- | --- |
| `.ant-modal-root` | 运行时规则为 `.yuna-scope .ref-settings-backdrop .ant-modal-root`；宿主探针命中 0 条 scoped 规则 | 接受 | 规则已完整带 `.yuna-scope` 前缀，只作用于面板子树内的设置弹层 |
| `.ant-modal-mask` | 规则为 `.yuna-scope .ref-settings-backdrop .ant-modal-mask` 与 `.yuna-scope .ref-uterm-root .ant-modal-mask`；宿主探针 0 命中 | 接受 | 同上；宿主遮罩规则来自宿主自身样式，不是 yuna 产物 |
| `.ant-modal-wrap` | 规则为 `.yuna-scope .ref-settings-backdrop .ant-modal-wrap`；宿主探针 0 命中 | 接受 | 同上 |
| `.ant-btn-primary` | 规则为 `.yuna-scope .ref-uterm-root .ant-modal-footer .ant-btn-primary.ant-btn-dangerous`；宿主探针 0 命中 | 接受 | 选择器链限定在面板内终端根与弹层底部，宿主按钮不受影响 |

补充实测：

- 运行时未加前缀的 `.ant-modal-root .ant-modal-mask` / `.ant-modal-wrap` 来自宿主自身 `src/renderer/index.css:269`，不是 yuna 产物。
- antd 弹层（会话下拉）portal 到 `body`，`closest('.yuna-scope') = false`，作用域样式无法命中；当前依赖宿主与面板同为 light 方案保持一致。
- 约束：面板方案必须与宿主 `ConfigProvider` 主题一致，否则弹层会与面板脱节；面板内应提供同方案 `ConfigProvider` 与指向作用域根的 `getPopupContainer`。

评审结论：4 条 host 冲突均接受、无需覆盖。tailwind 2 条（`.active` / `.bubble`）仍为候选级提示，尚未形成确定性污染结论，留待门禁签字时一并确认。

## 4. 提取口径

- 比较单位为 class token：除属性选择器与引号文本外，任意位置的 `.class` 均计入 class 集合（含 `:not()` / `:is()` / `:has()` / `:where()` 等函数型伪类参数），仅排除作用域类名 `yuna-scope`。
- 冲突粒度：每个命中的类名输出一条（`selector` 形如 `.active`），同名类按来源去重，host 保留宿主文件出现顺序，tailwind 保留候选类排序。
- 工具类候选提取：递归扫描 `src/renderer/src/**/*.{ts,tsx}` 的全部字符串字面量（含 `className` 值与模板字面量片段），按空白拆分后仅保留白名单 token。
- 泄漏判定：以 `transformCss` 改写后的 8 个文件拼接产物为输入，逐条逗号拆分后的选择器判定，`@keyframes` 与 `@font-face` 内部除外。

## 5. A4 面板挂载实测补充

详细证据见 `docs/ai-yuna-replacement/p0-results.md` 的 A4 小节，本节只摘录与门禁判定相关的结论。

### 5.1 通过项

- **无 Provider / I18n 运行时报错**：Runtime / Log 全流程 0 error / 0 exception，仅有 vite debug、React DevTools、`motion()` 弃用、React Router future flag 等已知噪声。
- **作用域挂载与注入**：`.yuna-scope` 数量 1；根元素 `data-ui-style="mac-codex"`、`data-color-scheme="light"`。
- **`:root` 零泄漏**：yuna 变量仅存在于 `.yuna-scope` 内。
- **宿主观感零污染**：点击前后宿主关键节点抽样样式完全一致。
- **发送与气泡**：发送可用，用户气泡 1 个；0~7.5s 每 500ms 采样 assistant 槽位恒为 1，无重复空气泡。
- **会话与宽度记忆**：新建会话清空消息并显示快捷操作；切换历史会话恢复消息；拖拽 359→479px 后 `terminal-ai-drawer-width=480`，重载后宽度恢复 479px。

### 5.2 受限项（仍未闭环）

- **真实流式生成不可验证**：环境模型密钥无效，上游返回 HTTP 401（`AI_NoOutputGeneratedError`），生成约 1.3s 内失败，无法观察真实 token 流。
- **失败态留空 assistant 气泡**：失败后仅渲染空的 `.ref-md-root`，无错误提示或重试入口。
- **浅色面板与暗色抽屉壳混叠**：抽屉壳固定 `#20242d`，面板为 light 方案且 surface 半透明，消息区出现大块暗色，存在可读性风险。
- **HMR 未验证**：受「不改产品源码」约束，未触发 yuna 源样式修改。
- **手动 editor / agent 两布局核对**：本次 P1-2a 未执行，仍待人工验收。

## 6. P0-10 门禁状态

> 门禁定义：四项污染检测全绿 + PoC 面板可用 + 契约确认 + 退役清单签字，通过后才进入 P1。以下状态严格按现有证据填写，未签字项不得视为通过。

| 门禁项 | 当前状态 | 证据 | 剩余动作 |
| --- | --- | --- | --- |
| 出站泄漏（findLeaks = 0） | 已通过 | 第 2 节脚本统计 + 第 2.1 节 A4 实测 | 无 |
| 宿主 `.ant-*` 入站冲突 4 条 | 已通过（评审接受） | 第 3.1 / 3.3 节，A4 宿主探针 0 命中 | 无（需保持面板与宿主主题一致） |
| tailwind 工具类候选 2 条 | 待 Sir 确认 | 第 3.2 节；候选级、非确定性结论 | 门禁签字时确认是否登记豁免 |
| 污染检测①：`html` / `body` 重置 | 已通过 | A4 宿主节点抽样样式点击前后一致 | 无 |
| 污染检测②：antd 外观 | 已通过 | 4 条 host 冲突均带作用域前缀且宿主探针 0 命中 | 无 |
| 污染检测③：类名交集 | 部分通过 | host 4 条已接受；tailwind 2 条仍为候选级 | 待 Sir 确认候选级处理口径 |
| 污染检测④：CSS 变量 / `:root` | 已通过 | A4 实测 `html` 上 yuna 变量全为空，变量仅在 `.yuna-scope` 内 | 无 |
| PoC 面板可用 | 部分通过 | 第 5.1 节通过项；第 5.2 节仍有限制项 | 补有效模型密钥复跑真实流式；修复失败态空气泡与亮暗混叠；补 HMR 验证 |
| `featureType` / 事件契约确认 | 文档已定稿，签字待 Sir | `design.md` 第 9.4 节、`retirement-baseline.md` | Sir 签字确认 |
| 退役清单（G1-G4 / 冻结 / 保留） | 清单已产出，签字待 Sir | `design.md` 决策 8、`retirement-baseline.md` | Sir 签字确认 |
| P1-2 插槽回归 | 自动化已跑，非全绿；人工布局核对未做 | 第 7 节 | 处置既有失败或经 Sir 豁免；补 editor / agent 两布局人工核对 |

**总体结论：P0-10 尚未通过。** 出站泄漏与 4 条 host 冲突已有实测结论，但 tailwind 候选、PoC 受限项、契约确认与退役清单签字仍未闭环，不能记为「门禁全绿」。

## 7. P1-2a yuna 全量回归测试结果

### 7.1 执行方式与环境

- 命令：`pnpm jest src/renderer/packages/ide/src/features/yuna --runInBand --forceExit`
- 基线：分支 `vite`，HEAD `77975ae1`；两次测试执行期间工作区无未提交改动。
- 全量单批运行在 1 分钟内完成，未触发超时，因此无需按子目录拆分；为确认失败可复现，连续执行两次。

### 7.2 分批结果表

| 批次 | 范围 | 测试文件数 | Suite 结果 | Test 结果 | 耗时 |
| --- | --- | --- | --- | --- | --- |
| 第 1 批 | yuna 全量（单批） | 205 | 通过 203 / 失败 2 / 共 205 | 通过 1562 / 失败 3 / 共 1565 | 56.8s |
| 复跑 | yuna 全量（单批） | 205 | 通过 203 / 失败 2 / 共 205 | 通过 1562 / 失败 3 / 共 1565 | 52.3s |

测试文件分布（仅用于必要时分批，本次未使用）：

| 子目录 | 测试文件数 |
| --- | --- |
| utils | 79 |
| components | 70 |
| hooks | 21 |
| extensions | 17 |
| explorer | 12 |
| styles | 2 |
| `__tests__`（顶层） | 1 |
| bootAnims | 1 |
| mock | 1 |
| types | 1 |

### 7.3 数量门槛

- 实际执行 1565 条，满足「≥185 条」要求。
- 用例通过率 99.81%（1562 / 1565）；suite 通过率 99.02%（203 / 205）。

### 7.4 失败清单

| # | Suite | 失败用例 | 失败原因 | 是否既有失败 |
| --- | --- | --- | --- | --- |
| 1 | `components/settings/__tests__/SettingsCapabilityPanel.test.tsx` | 通用面板说明文字对比度：说明文字与提示语不再使用 `--void-fg-3`，改用达标的次级前景色令牌 | `expect(hintBodies[0]).toContain('var(--void-fg-2)')` 失败；实际取到的规则体为 `margin: 6px 0 0;`，未包含目标令牌 | 是。基线 `77975ae1` 干净工作区可稳定复现，两次全量均失败 |
| 2 | `utils/__tests__/monacoIdempotent.test.ts` | monaco 全局注册幂等：重复加载 monacoSetup 只配置一次 loader | Jest 解析 monaco-editor ESM 失败：`monaco.contribution.js` 的 `import` 语句无法在 CJS 环境执行（`Cannot use import statement outside a module`） | 是。全量顺序下两次均失败；单文件隔离运行通过，判定为顺序 / 模块缓存相关的既有问题 |
| 3 | `utils/__tests__/monacoIdempotent.test.ts` | monaco 全局注册幂等：已配置标记存在时不再调用 `loader.config` | 同上，均由 `loadMonacoSetup()` 触发 `monacoSetup.ts:6` 的 monaco-editor ESM 导入 | 是。同上 |

说明：本次未修改任何测试或生产代码，未通过改测试凑绿。

### 7.5 P1-2a 结论

- 插槽相关用例集（`agentChatPanelSlots`、`yunaPopupContainer`、`composerOverlays` 等）在本次全量中全部通过。
- 但 yuna 全量未达到「既有测试全绿」：2 个 suite / 3 个用例为基线既有失败，其中 1 个为稳定失败、2 个为全量顺序下的模块解析失败。
- 因此 P1-2 的自动化门槛暂不能判定通过；需先处置上述既有失败，或由 Sir 明确豁免后，再补 editor / agent 两布局人工核对。

## 8. 结论

- 出站泄漏 0 条，与 A4 实测一致；`:root` 零泄漏、宿主观感零污染。
- 宿主 `.ant-*` 入站冲突 4 条经 A4 实测与评审全部接受，理由为规则已带作用域前缀且宿主探针 0 命中；tailwind 2 条仍为候选级提示，待 Sir 确认。
- P0-10 门禁尚未通过：契约确认与退役清单签字待 Sir，PoC 仍有受限项，P1-2 自动化回归非全绿。
- P1-2a 已执行 yuna 全量 205 suites / 1565 tests，满足数量门槛；失败 2 suites / 3 tests，均为基线既有失败，未做任何测试或生产代码改动。
