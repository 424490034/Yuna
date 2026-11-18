# 六期 WS-PL 第三批 PL7~PL9 验收证据

- 分支：`port/omp-w14-pl`
- 基线提交：`40a07ea41`
- 验收日期：2026-11-18
- 范围：插件生态 CLI 市场导入 / 清单迁移 / 自动更新、安装状态与错误 UI、生态全链路验收

## PL7 导入 / 迁移 / 自动更新

| 能力 | 落地文件 | 说明 |
| --- | --- | --- |
| 清单迁移兼容 | `pluginFs.ts` | 新增 `.omp-plugin/plugin.json`、`.omp-plugin/marketplace.json` 识别并优先于旧生态位置；根位置与 `.claude-plugin` 保持向后兼容 |
| CLI 市场导入 | `importCliMarketplaces.ts` | `installLocation` 本地物化优先；缺失时回落 `~/.claude/plugins/marketplaces/<name>`；返回 `imported/failed/skipped` |
| 幂等去重 | `importCliMarketplaces.ts` | 同名市场跳过（`already-exists`），同源（本地目录/远程地址+ref）跳过（`duplicate-source`） |
| 自动更新编排 | `marketplaceAutoUpdate.ts` | `off/notify/auto` 三档；过期市场 24h 刷新；单条失败不阻断；刷新失败不阻断检查 |
| 自动更新服务 | `PluginManagerService.ts` | 模式持久化、`refreshStaleMarketplaces`、`listMarketplaceUpdates`、`runMarketplaceUpdates`、启动调度 |
| 启动接线 | `routerWin/ide/win.ts` | IDE 窗口加载后后台执行自动更新，失败静默不阻塞启动 |
| RPC | `pluginRpc.ts` | `plugins:getAutoUpdate` / `setAutoUpdate` / `checkUpdates` / `upgradeAll` |

测试：

- `__tests__/pluginManifestMigration.test.ts`：`.omp-plugin` 优先级与旧位置回落
- `__tests__/importCliMarketplaces.test.ts`：本地/远程映射、缓存回落、同名/同源幂等、软失败
- `__tests__/marketplaceAutoUpdate.test.ts`：off/notify/auto、失败隔离、过期选择
- `__tests__/marketplaceUpdateService.test.ts`：真实安装后探测更新、notify 只报告、auto 真实升级、off 跳过

## PL8 状态 / 错误 / UI

| 能力 | 落地文件 | 说明 |
| --- | --- | --- |
| 安装进度与取消 | `pluginInstall.ts` | 阶段 `resolving → materializing → verifying → writing`；阶段边界检查取消信号，提交前取消不触碰旧安装 |
| 安装任务表 | `pluginInstallJobs.ts` | 任务生命周期、同键复用、取消、终态归类、旧版本保留提示、历史上限 |
| RPC 任务通道 | `pluginRpc.ts` | `plugins:startInstall` / `installJob` / `listInstallJobs` / `cancelInstall` |
| 安装进度 UI | `plugins/PluginInstallProgressCard.tsx` | 阶段条、取消、重试、失败原因、`旧版本已保留` 提示；无任务时不渲染空白卡片 |
| 安装任务 hook | `plugins/usePluginInstallJob.ts` | 发起、400ms 轮询、取消、重试、成功刷新 |
| 失败原因文案 | `plugins/pluginInstallErrorText.ts` | 签名/完整性/工作区/市场/网络等错误码本地化 |
| 自动更新 UI | `plugins/PluginAutoUpdateCard.tsx` + `usePluginAutoUpdate.ts` | 策略选择、检查更新、全部升级、更新列表、加载态 |
| 主题规范 | `styles/index.css` | 进度条/更新列表仅使用 `--void-*` 令牌与既有共享类，无内联样式与硬编码颜色 |
| Loading 强制 | 两个面板与卡片 | 所有后端交互按钮在请求期间禁用并显示进行中文案 |

测试：

- `__tests__/pluginInstallJobs.test.ts`：阶段上报、失败原因、回滚提示、取消、任务复用
- `__tests__/pluginInstallProgress.test.ts`：阶段顺序、取消后旧版本仍可读、预取消拒绝
- `plugins/__tests__/PluginInstallProgressCard.test.tsx`：空态、运行中取消、失败原因/回滚/重试、取消后重试
- `plugins/__tests__/PluginAutoUpdateCard.test.tsx`：策略读取、检查更新、全部升级、无更新禁用

## PL9 插件生态全链路

- `__tests__/pluginEcosystemE2E.test.ts`
  - 签名插件安装：写入安装元数据（`signatureStatus=verified`、`signatureKeyId`）
  - 运行时贡献：技能出现在 `buildPluginRuntimeState`
  - 升级：`1.0.0 → 2.0.0`，技能内容与元数据同步更新
  - 启停：停用后运行态无贡献，重新启用恢复
  - 卸载：目录删除、运行态清空
  - 签名信任：未信任密钥默认拒绝（`plugin-signature-untrusted`），显式确认后可安装
- `__tests__/pluginRpcPl7Pl9.test.ts`
  - 任务式安装经 RPC 启动并轮询至成功终态
  - 自动更新配置读写、非法模式拒绝、检查更新通道
  - 取消不存在任务返回明确错误码

## 验证命令与结果

```text
pnpm exec eslint <本次改动文件>            # 通过（主进程/渲染进程分批执行）
pnpm run typecheck                         # 通过
pnpm exec jest src/main/utils/aiRuntime/ide/plugins src/renderer/packages/ide/src/features/yuna/components/settings/plugins --runInBand --silent
                                           # 36 suites / 252 tests 全部通过
pnpm exec jest <settings theme conformance> # themeConformance、settingsStyleCoverage 通过
pnpm run rules:check                       # 通过（规则源/依赖放置/注释脱敏）
```

## 未完成项与风险

1. 未做 Electron 实机明暗主题视觉走查：本会话无交互桌面，仅通过主题规范静态测试与类名/令牌核对；建议交付前在 `pnpm start:debug:ide` 下打开设置-插件与市场-插件页核对间距、无空白卡片、无重复标题。
2. 远程 git/github 安装的取消在阶段边界生效：克隆/下载进行中不会立即中断，完成后在提交前统一取消；已安装旧版本不受影响。

## PL9 缺口补齐（port/omp-fix-misc）

- 新增 pluginEcosystemPackagedLifecycle.test.ts：本地打包的插件包 + 市场清单，走真实安装 → 运行时贡献 → 检查更新 → 自动升级 → 禁用/启用 → 卸载。
- 证据：omp-fix-misc-closeout.md §8。
