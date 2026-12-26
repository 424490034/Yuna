# editor 窗口分模块压测（2026-12-26）

> 环境：vite worktree `fd19797bf`，隔离 IDE 调试实例（`PORT=5411`、CDP `9351`、Inspector `9352`、独立复制的 debug userData），
> 窗口 1200×800，左栏 200px，右栏 260px；工作区为 yuan-platform 主仓库。
> 通过 CDP `Input`、`Runtime.evaluate`、`Profiler` 与 PerformanceObserver 采样。
> 长任务 = 主线程 longtask（PerformanceObserver）；rAF gap = 相邻帧间隔 >50ms 的最大值。

## 1. 终端（xterm / PTY）

| 场景 | 结果 |
| --- | ---: |
| 输入往返：输入写标记文件命令 → 文件落盘 | 26 ms |
| 20,000 行 × 约 90 字节输出 → 完成标记 | 1.94 s |
| 上述输出期间 longtask | 0 个 |
| 上述输出期间最大 rAF gap | 0 ms |
| 输出后再次输入写文件 → 落盘 | 25 ms |
| 100,000 行输出（约 9.3 MB） → 完成 | 8.43 s |
| 100k 行期间 longtask | 3 个，共 243 ms，最大 85 ms |
| 100k 行最大 rAF gap | 85 ms |
| 100k 行后 DOM / JS heap | 1,886 / 432 MB |

结论：终端大输出吞吐正常（约 1.2 万行/秒），期间仅有 85 ms 级短卡顿；DOM 不随行数增长。
**终端模块无需立即处理**，后续可关注 xterm 写入是否反而占满主进程 PTY 通道（本轮输入命令仍 25 ms 往返）。

## 2. 编辑器（Monaco）

- 2.23 MB 文件被硬限制拦截：`文件超过 2MB，编辑器暂不支持打开`。
- 1.49 MB / 20,000 行文件可正常打开并渲染首屏。
- **真实 25 KB 粘贴（Ctrl+V，500 行）**：156 ms，0 个 longtask，最大 rAF gap 0，DOM 1,848。
- **逐行注入 25 KB（`Input.insertText`，等价 500 次独立编辑）**：约 14.1~14.6 s，期间出现 14.1 s 单次 longtask；
  对照单次小输入 `EDITOR_PING` 仅 4 ms。
- CPU Profile（逐行注入）热点（self time）：
  `_addOutgoingEvent`（hideUnchangedRegionsFeature，~6.2 s）+ `setValue`（`editorValueStore.ts`，~4.2 s）+ GC 0.43 s。
  推测逐行 model change 每次都走 `@monaco-editor/react` 的 `onChange(getValue())`，把 1.5 MB 文本写入
  `editorValueStore`，而 Monaco 侧同时产生大量 outgoing events；真实一次粘贴走单次 model change，因此不卡。

结论：真实用户粘贴性能良好；**超大多行批量注入/自动逐行输入**存在可优化空间，但不是当前用户路径的首要瓶颈。
如需优化，下一轮可把 `onChange` 的全文写入改为合并（每帧一次）或仅在保存/发送时读模型，避免 1.5 MB × 500 次文本传递。

## 3. AI 对话框（Agent chat）

| 场景 | 结果 |
| --- | ---: |
| 16.2 KB（200 行）草稿 `Input.insertText` 直接写入（**非真实粘贴**） | 1.12 s 总计，其中 **602 ms 单次 longtask / 600 ms rAF gap** |
| 草稿写入后 DOM / heap | 2,033 / 403 MB（启动时 1,840 / 407 MB） |
| 清空草稿 | 额外 103 ms longtask |
| 模型选择器（5 个模型）打开 | 39~42 ms，0 longtask；DOM 1,902 |
| 发送真实短提示到 `deepseek-v4.1-flash` | 成功完成；回复「1 加 1 等于 2，Sir。」 |
| 上述一轮期间 longtask | 4 个，共 304 ms，最大 90 ms；max rAF gap 175 ms |
| 上述一轮后 DOM / heap | 1,880 / 524 MB |

结论：发送与回复渲染没有出现严重卡顿，模型等待属正常网络延迟。

**更正：真实粘贴不会走上面的 602 ms 路径。** `ComposerRichInput` 只在 `onPaste` 中调用
`createPastedTextArtifact`（≥10,000 字符且 ≥10 行）把大段文本转成虚拟粘贴附件
`ref-inline-paste-chip`；CDP 的 `Input.insertText` 不产生 paste 事件，因此绕过了该分流，
才把全文直接插入了 contenteditable。本次补充了粘贴分流回归测试：
`composerPlainTextPaste.test.tsx` 的大段多行粘贴断言生成 paste chip 且正文不包含全文；
与 `pasteArtifact.test.ts` 共 15 项通过。所以该功能本身没有失效，602 ms 只是非粘贴注入路径的数据。

### 真实剪贴板复验（2026-12-26，隔离实例 PORT=5412 / CDP=9361）

用系统剪贴板写入 17,689 字符 / 200 行文本，在 composer 取得真实焦点后发送 Ctrl+V：

- 51 ms 内出现 1 个 `ref-inline-paste-chip`，展示「粘贴文本 #1 / 200 行」；
- 输入框 innerText 仅 17 字符，不包含原草稿正文；粘贴事件 `clipboardData` 长度为 17,888（系统换行归一化）；
- 期间 longtask 0 个、最大 rAF gap 0 ms；DOM 1,458、heap 355 MB；
- 粘贴 chip 的 `data-void-paste-text` 保存全文（CRLF），属于预期的虚拟附件数据。

结论：**超长草稿转文本附件在真实剪贴板路径生效，无需针对该路径优化。**

另外观察到：发送成功并产生会话后，右上「对话列表」下拉仍只显示搜索框，没有会话条目；
本轮未定位（非性能问题，需后续单独排查）。

## 4. 其他

- 工作区搜索（`ScmResourceTree` 查询）：此隔离环境里 `@vscode/ripgrep` 的 `rg.exe` 缺失（`ENOENT`），
  搜索因环境问题失败，未形成有效性能结论。
- 本轮没有新的源码改动；前几轮 SCM 虚拟化 / 图表 / 剪贴板修复仍在工作区。
- 压测实例已停止，端口已释放，临时 worktree 与临时大文件已清理。
