# 六期 WS-L 扩展包验收（L4）证据

- 分支：`port/omp-fix2-qha`
- 基线：`4b2a6fb6b`
- 日期：2026-11-18
- 范围：L4 文档生命周期/格式化/代码操作（source only）与最小空格缩进策略

## 1. 验收入口

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 文档空闲关闭 | `lspDocumentLifecycleCore.ts`、`lspDocumentLifecycle.ts` | 空闲达到阈值关闭文档；在途磁盘写入时跳过 |
| 磁盘对账 | `lspDocumentLifecycleCore.ts` | 磁盘缺失按调用方要求关闭，不可读保持服务器副本，文本变化补发 `didChange` |
| 格式化仅整份源文档 | `lspQueryExecutor.ts` | `textDocument/formatting` 只带 `textDocument` 与缩进参数，不带 range |
| 最小空格缩进 | `lspIndentDetection.ts`、`lspFormatOptions.ts` | 无相邻增量时取最小多空格宽度；editorconfig 优先，其次内容侦测，最后两空格 |
| Source code action | `lspCodeActions.ts` | 显式 source 菜单并行补取 `only: ['source']` 并按结构去重合并 |

## 2. 本轮补充用例

- 新增 `lspFormattingQuery.test.ts`：用真实 `executeLspQuery` 发起格式化，断言请求类型为 `DocumentFormattingRequest`、无 `range`、`options` 为 `{ tabSize: 2, insertSpaces: true }`。
- `lspFormatOptions.test.ts` 新增最小空格策略用例：没有相邻缩进增量时，`4` 空格与 `1` 空格噪声并存仍取 `4`。
- 既有 `lspIndentDetection.test.ts` 保留 JSDoc、模板字符串、CRLF 与混合缩进用例。

## 3. 验证命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/lsp/__tests__/lspFormatOptions.test.ts \
  src/main/utils/aiRuntime/ide/lsp/__tests__/lspEditorConfigChain.test.ts \
  src/main/utils/aiRuntime/ide/lsp/__tests__/lspIndentDetection.test.ts \
  src/main/utils/aiRuntime/ide/lsp/lspCodeActions.test.ts \
  src/main/utils/aiRuntime/ide/lsp/__tests__/lspDocumentLifecycle.test.ts \
  src/main/utils/aiRuntime/ide/lsp/__tests__/lspDocumentLifecycleCore.test.ts \
  src/main/utils/aiRuntime/ide/lsp/__tests__/lspFormattingQuery.test.ts \
  --runInBand --forceExit
```

结果：7 套 / 56 条通过。

```bash
pnpm run typecheck
pnpm run rules:check
pnpm run docs:lint
```

结果：类型检查、规则校验、文档校验均通过。

## 4. 边界

- 格式化链路在进程内用真实查询执行器与临时文件系统目录验证，未启动完整 Electron 编辑器窗口做可视化核对。
- 缩进策略只覆盖缩进风格与宽度，不改变具体语言服务器的格式化结果。
