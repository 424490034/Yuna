# 七期设置面板实机巡检记录

- 日期：2026-11-20
- 分支：`port/omp-phase7`
- 启动：`pnpm run start:debug:ide`
- 打开方式：通过 `app:requestOpenSettings` 导航到 `phase7`
- 环境：Windows / Electron / 本地 NodeServer

## 巡检范围

- 左侧设置导航新增“七期能力”入口。
- 8 个设置分区与 21 个字段正常渲染。
- “运行时工具”展开后挂载 13 个运行卡片：
  - 沙箱执行
  - Tiny 模型
  - WebKit 宿主
  - 下载队列
  - Spotlight 搜索
  - OVNFS 工作区
  - 本地预测
  - 专业工具
  - WebKit 安装与更新
  - 进程启动
  - OVNFS 准备任务
  - 运行时健康
  - PTY 终端

## 结果

- 浅色主题：导航、卡片、字段、按钮与提示文本正常显示。
- 深色主题：卡片背景为 `rgb(21, 28, 34)`，文字为 `rgb(243, 247, 248)`，对比正常。
- 运行时 RPC 均返回 200，未出现 404/500。
- Tiny：显示缓存目录、0 个就绪、0 个损坏、0 B 占用与空态。
- WebKit：显示本机宿主路径、`missing` 原因与空态提示。
- 下载队列：显示默认下载根目录与空态。
- Spotlight：默认关闭，显示策略并禁用查询。
- OVNFS：显示 `worktree` 后端、默认关闭与 0 个任务。
- 本地预测：显示已停止、`ngram` 引擎与空统计。
- 专业工具：显示 IDA Pro/MarkIt/Stencil/Sharpshooter 均未启用、未配置。
- WebKit 安装与更新：显示路径字段、开关、操作按钮与状态 JSON。
- 卡片边界检查：未发现子元素横向越界。

## 发现并修复

- 问题：`browserRpc` 的 `SETTINGS_NAV_WHITELIST` 未包含 `phase7`，浏览器页无法通过 `app:requestOpenSettings` 打开七期设置。
- 修复：白名单加入 `phase7`，补充 `browserRpc.test.ts` 用例。
- 复验：导航返回 `{ ok: true }`，七期设置页正常打开，运行时卡片正常挂载。
