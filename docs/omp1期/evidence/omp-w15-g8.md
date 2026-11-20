# 六期 WS-G G8 证据：搜索 JS 门浏览器兜底

- 分支：`port/omp-fix-acc`
- 基线：`0feffc90e`（本轮补测起点）
- 日期：2026-11-18
- 范围：真实 Electron BrowserWindow 渲染 JS 门页面、关闭截止、无孤儿窗口；webFetch 接入同一兜底路径

## 1. 真实 Electron 验收

验收脚本：`scripts/e2e-js-render/run.mjs`

流程：

1. 用 `esbuild` 打包生产 `jsRenderHost`、`jsFallbackCore`、`jsRenderLeaseCore`（`electron` 外置）。
2. 用 `playwright-core` 的 `_electron` 启动真实 Electron。
3. 静态抓取模拟返回 `403` + `enable javascript`，触发 `fetchHtmlWithJsFallback` 的 JS 兜底。
4. 兜底渲染 data URL 页面，页面脚本把 `STATIC-WALL` 改为 `JS-RENDERED`。
5. 再对一个永不响应的本地 HTTP 端点渲染，验证超时返回 `null`。
6. 检查活跃渲染数、孤儿租约数与 BrowserWindow 数。

真实结果：

```text
[g8] 结果: {"via":"js","gateHtml":"<html><head><title>gate</title></head><body><div id=\"app\">JS-RENDERED</div>...","timeoutNull":true,"activeRenders":0,"orphaned":0,"windows":0}
[g8] PASS
```

| 验收点 | 结果 |
| --- | --- |
| JS 门触发兜底 | `via=js`，页面 HTML 含 `JS-RENDERED` |
| 超时关闭截止 | 无响应页在 1200ms 内返回 `null` |
| 无活跃渲染残留 | `activeRenders=0` |
| 无孤儿租约 | `orphaned=0` |
| 无孤儿窗口 | `windows=0` |

## 2. webFetch 接入兜底

`webFetch` 在以下两处遇墙时调用 `renderHtmlWithBrowser`，并用 reader 链从渲染 HTML 抽取正文：

- 非 2xx 且识别为反爬墙；
- 2xx 但页面为挑战页/JS 门。

兜底成功时 `extractor=browser`，返回渲染后的正文；渲染失败或仍为墙页时保持原有 Firecrawl/可操作错误路径。

单测：`src/main/utils/ai/tools/openclaw/webFetch/__tests__/webFetchBrowserFallback.test.ts`

```text
pnpm exec jest src/main/utils/ai/tools/openclaw/webFetch/__tests__/webFetchBrowserFallback.test.ts --runInBand
```

结果：1 套 / 1 条通过；静态 403 墙触发渲染入口，返回 `extractor=browser` 且正文含 `RENDERED CONTENT`。

## 3. 验证命令与结果

```text
node scripts/e2e-js-render/run.mjs
pnpm exec jest src/main/utils/ai/tools/openclaw/webFetch/__tests__/webFetchBrowserFallback.test.ts --runInBand
pnpm exec eslint src/main/utils/ai/tools/openclaw/webFetch/tool.ts src/main/utils/ai/tools/openclaw/webFetch/__tests__/webFetchBrowserFallback.test.ts
pnpm run typecheck
pnpm run rules:check
pnpm run docs:lint
```

结果：Electron 验收 PASS；jest 通过；ESLint 无告警；类型检查通过；规则与文档校验通过。

## 4. 边界

- JS 门页面为本地 data URL，无响应页为本地挂起端口；未访问公网反爬页。
- 未配置代理/真实搜索厂商账号；搜索页抓取复用同一 `renderHtmlWithBrowser` 入口，本轮以 JS 门兜底与 webFetch 接线为主。
