# editor 窗口性能实机排查（2026-12-25）

> 环境：vite 分支 `45355c43b` 的隔离 worktree，`PORT=5397` / CDP `9337` / inspector `9338`，
> 独立复制的 IDE debug userData，窗口 645×800，左侧栏 200px，工作区为 yuan-platform 主仓库。
> 工作区当时有 7,566 个待提交变更（含多个未忽略的构建产物目录）。

## 1. 重载启动（Vite 已预热）

| 指标 | 实测 |
| --- | ---: |
| DOMContentLoaded | 569 ms |
| load | 631 ms |
| UI 可用（出现「资源管理器」与 monaco-workbench） | 约 4.4 s |
| document 元素数 | 1,448 |
| JS heap | 约 360 MB |
| 请求数 | 250（dev 模块图） |
| `/api/ide/settings/rpc` | 10 ms |
| `/api/ide/preferences/rpc` | 3 ms |

结论：正常重载后启动链没有明显长 RPC；主要成本在 dev 的模块图与 App 首屏挂载。

## 2. 打开「源代码管理」的卡顿（首要瓶颈）

| 指标 | 实测 |
| --- | ---: |
| 点击「源代码管理」到主线程恢复响应 | **51.3 s** |
| 渲染的变更行 | 7,535（仅 `.ref-scmv-row`，不含目录行） |
| document 元素总数 | **179,285** |
| JS heap | 约 853 MB（较启动时 +493 MB） |
| 应用自身 longtask 日志 | 连续 700~1100 ms；首次重载后还有 2691 ms |

DOM 构成：indent-guide 53,860、codicon 22,690、row-action 22,659、row 7,553、dir-row 2,414。

根因：`ScmResourceTree` 把 `visibleNodes` / `sortedResources` **全量 map 成 DOM**（未虚拟化），
每行还包含多级缩进 span、文件图标、badge 与 3 个操作按钮，导致单个 7.5k 文件的工作区
产生 17.9 万元素和数百 MB 堆内存。

### 优先优化建议

1. **P0：给 `ScmResourceTree` 做固定行高虚拟化**（行高统一 22px，同 `ScmGraphView` 用
   `@tanstack/react-virtual`）。只渲染视口 ± overscan，滚动容器沿用
   `.ref-editor-sidebar-scroll--scm-changes`；导航列表同步按当前窗口切片。预期元素从 17.9 万降到 <2k，
   打开时间从分钟级降到秒级。
2. **P0：去掉逐级缩进 span**。现在 `renderIndent(depth)` 每层生成一个 `ref-scmv-indent-guide`，
   单独占 5.4 万元素；改为行 `padding-left: calc(var(--depth) * 12px)` 或 CSS 变量即可。
3. **P1：行内动作按需渲染**。7.5k 行每行 3 个操作按钮（46k 元素中的大头），可改成
   选中/悬停时只渲染当前行动作，或事件委托到树根。
4. **P1：大变更集分组默认策略**。在未完成虚拟化前，可对超大分组默认折叠一级目录/首屏截断，
   但会改变交互，需要先确认再做。

## 3. SCM 提交图表与复制菜单

- **图表窄侧栏丢失提交主题**：200px 侧栏下 `.ref-scm-gv-subject` 被 `ref` 徽章、作者、时间、
  操作按钮挤到 0 宽，只能看到作者与日期。已用容器查询修复：宽度 ≤420px 隐藏作者/时间/操作并
  给主题预留 96px；≤280px 再隐藏引用徽章。修复后 200px 侧栏可看到提交主题（见
  `docs/perf/evidence/2026-12-25-editor-scm-graph.png`）。
- **右键复制提交 ID / 消息报错**：平台桥 `window.electron.clipboard.writeText` 在 Electron 44
  的上下文隔离对象中调用时抛 `Cannot read properties of undefined (reading 'writeText')`。
  `yunaShellMock` 现在先尝试平台桥，桥缺失/抛错回退 `navigator.clipboard`，两者都失败才返回
  `{ ok: false, error }`；SCM 菜单读取返回的 `ok` 后如实提示失败。实机验证点击菜单后剪贴板
  内容为对应提交消息。

## 4. 其他观察（未修）

- 打开源码管理后，`DshRemoteSnapshotStream.consume → ClientWorkspaceModel.replaceBaseline` 抛出
  `Cannot read properties of undefined (reading 'filter')`；与 SCM 卡顿叠加会污染错误提示。
- `ext-host-node` 启动出现「等待宿主 Ready 消息超时（30000ms）」。
- 上述两项都可单独排查，不属于本轮 SCM 图表/复制修复范围。

## 5. 第二轮：SCM 变更树虚拟化（已完成）

实现：`ScmResourceTree` 在行数 >120 时使用固定 22px 行高的窗口计算
（`scmTreeVirtualWindow.ts`），只渲染视口 ±12 行，树用上下 padding 保持滚动总高度；
滚动事件与 ResizeObserver 驱动窗口更新；自动定位会先滚动到目标索引再聚焦。

| 指标 | 优化前 | 优化后 |
| --- | ---: | ---: |
| 打开「源代码管理」到主线程恢复 | 51.3 s | **约 0.79 s** |
| document 元素数 | 179,285 | **约 2,161** |
| SCM 行 DOM | 7,535 变更行 | 11 行（首屏窗口） |
| JS heap（打开后） | 853 MB | 约 388~411 MB |
| 滚动到中段渲染窗口 | 全量 | 42 行，首行已滚动到对应目录深处 |

隐藏视图修复：从 SCM 切回资源管理器时，SCM 视图仍会挂载，`clientHeight` 变成 0；
若按 0 视口计算会退化成全量渲染（实测切换后 180,448 元素、切换耗时 3~5s）。
现在高度为 0 时保留上一次窗口。复测：

- 切到资源管理器首轮约 98ms，DOM 2,518，堆 468MB；
- 5 轮 SCM↔资源管理器切换共 3.18s（含脚本固定 2.5s 等待），DOM 稳定 2,679，堆约 384MB；
- 连续切换不再造成 18 万 DOM 与堆上涨。

测试：新增 `scmTreeVirtualWindow` 7 项单测、`ScmResourceTree.virtualization` 集成测试；
原 `ScmResourceTree.test.tsx` 25 项全部通过。实机验证后已停止隔离调试实例并清理 worktree。
