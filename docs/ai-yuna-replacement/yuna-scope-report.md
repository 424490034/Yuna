# yuna 作用域冲突与泄漏统计报告

> 生成命令：`pnpm exec tsx scripts/yuna-scope/cli.ts`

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

## 4. 提取口径

- 比较单位为 class token：除属性选择器与引号文本外，任意位置的 `.class` 均计入 class 集合（含 `:not()` / `:is()` / `:has()` / `:where()` 等函数型伪类参数），仅排除作用域类名 `yuna-scope`。
- 冲突粒度：每个命中的类名输出一条（`selector` 形如 `.active`），同名类按来源去重，host 保留宿主文件出现顺序，tailwind 保留候选类排序。
- 工具类候选提取：递归扫描 `src/renderer/src/**/*.{ts,tsx}` 的全部字符串字面量（含 `className` 值与模板字面量片段），按空白拆分后仅保留白名单 token。
- 泄漏判定：以 `transformCss` 改写后的 8 个文件拼接产物为输入，逐条逗号拆分后的选择器判定，`@keyframes` 与 `@font-face` 内部除外。

## 5. 结论

结论：当前存在 0 条出站泄漏与 4 条宿主入站冲突，暂不能作为 P0-2 门禁通过的证据；需按第 2 节与第 3.1 节清单处理或明确豁免后复跑本命令。
