# Tasks: fix-cli-launch-chain

## T1 launch 懒安装

- [x] T1.1 `launch.ts`：新增 `ensureToolInstalled`（探测 → 未装则 runPackageInstall → 返回结果），launch 主流程前置调用
- [x] T1.2 单测：懒安装三分支（未装→装→拉起 / 装失败→错误返回 / 已装→直接拉起 / 探测失败但 store installed→直接拉起）

## T2 连接对账

- [x] T2.1 新增 `server/ai/codeCli/connectionAudit.ts`：extractConnectionFromFiles（每 CLI 解析规则）+ buildConnectionComparison（含网关哨兵剥离比对）纯函数
- [x] T2.2 路由 `CodeCliGetConnection`：枚举 + handler（readAllConfigFiles + resolveProviderConfig + 纯函数比对）+ 挂载
- [x] T2.3 渲染层 `useCliConnectionAudit` hook + ContentPanel 顶部警示条（VersionStatusCard 下方常驻，含磁盘/面板模型摘要与重新保存指引）
- [x] T2.4 单测：connectionAudit 纯函数 15 用例（每 CLI 提取规则 7 + 容错 3 + 比对 4 + handler 级 4）全过

## T3 checkClaudeLogin

- [x] T3.1 新增 `aiRuntime/codeCli/claudeLogin.ts`：checkClaudeLogin 平台分流（mac Keychain+文件 / win+linux 文件），只读不取值
- [x] T3.2 路由 `CodeCliCheckClaudeLogin`：枚举 + handler + 挂载
- [x] T3.3 渲染层 `useCheckClaudeLogin` hook + Claude 卡片登录徽标 tag（own-login 行内 Tag，已登录绿/未登录灰）
- [x] T3.4 单测：claudeLogin 探测（mock fs / child_process，三平台分支）5 用例全过

## T4 模型级端点过滤（核验记录，不改代码）

- [x] T4.1 核验 ModelCatalogItem 字段：无协议/端点字段（仅 id/name/provider/contextWindow/type/supportsReasoning），精确过滤无数据源；现有账户级过滤 + NON_CHAT_MODEL_TYPES 排除已是合理实现，不改代码（YAGNI，用户确认）

## T5 验证收尾

- [x] T5.1 回归：codeCli handler 全部既有用例 + gateway 全量（哨兵行为不变）— 81/81 过，4 个预存失败套件（launcher/bundledNode/terminals/packageManager）与 W1 stash 基线一致，与本变更无关
- [x] T5.2 typecheck 0 错误 + eslint 修改文件 0 报错；冒烟指引：真实环境验证未装工具点启动→自动安装→拉起、手改 settings.json 模型名→警示条出现、claude own-login 行显示登录 Tag
