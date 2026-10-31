# DeepSeek 娘桌宠 一期

> 桌宠体系重构一期：移除 aikk×OpenClaw 旧链路，引入开源库 dsh-whale-girl-pet 的「DeepSeek 娘」桌宠前端，与 ide 内核的事件驱动交互放到二期。

## 1. 背景与目标

- 项目原有 aikk 桌宠设计，后端接入 OpenClaw，**从未启用**；前端配置页、设置向导、控制中心磁贴、右键菜单操作、录音会话协调等围绕其构建的代码长期闲置。
- 目标一：**彻底清理** aikk 后端逻辑与前端配置页，壁纸窗口启动入口不再受「OpenClaw 未启动」门禁限制。
- 目标二：**引入 DeepSeek 娘桌宠前端**（提取开源库 dsh-whale-girl-pet 的渲染与交互能力，移植为 React 组件），在现有 KK 桌宠透明窗口内运行。
- 目标三：**保留精灵球（KKOrb）**，二期支持用户在「精灵球 / DeepSeek 娘」双宠物间切换。

## 2. 一期范围边界

### 2.1 一期做

| 事项 | 说明 |
| --- | --- |
| aikk 后端清理 | 删除 `src/main/utils/aiKK/`、`src/main/utils/nodeServer/server/ai/aiKK/` 及类型、路由注册、URL 枚举、preload 频道、OpenClaw 侧部署回调 |
| aikk 前端清理 | 删除设置页 AIKKConfig、TraceSettings 内 AIKK 区、`apis/ai/aiKK.ts`、browserMock/preload.d.ts 频道声明、右键菜单 aikk 操作、录音会话协调 hooks |
| 桌宠窗口管理重建 | 精简版 petDesktop nodeServer 路由（status/open/show/hide/boundsSet），窗口管理不再依赖 aiKK 模块 |
| 启动入口去门禁 | 控制中心磁贴改为「桌宠开关」，仅开/关窗口，不再依赖 OpenClaw 网关状态 |
| 鲸鱼娘前端移植 | 动画舞台（双 video 缓冲 + shadow DOM）、待机轮播、点击/双击/拖拽交互、睡眠系统、时间感知、本地气泡 |
| 动画资源引入 | 46+ 透明 WebM 动画以 `import.meta.glob` 方式纳入构建 |
| 精灵球保留 | KKOrb 组件保留视觉与本地交互，剥离 aikk 通信依赖，等待二期双宠切换 |

### 2.2 一期不做（详见 [05-二期待办.md](./05-二期待办.md)）

- ide 内核事件驱动（工作链路动画：开工/轮播/收工庆祝/被打扰/超时看表）
- 桌宠聊天、语音输入输出、语音缓存
- 任务完成统计气泡（用时/消耗/花费三桶）、费用 pill、分时段看板
- 余额/天气查询、番茄钟/深夜关怀提醒
- 双宠物切换 UI（一期仅保留 KKOrb 代码资产）
- 贴边偷看（需要全屏点击穿透窗口，涉及窗口架构调整）

## 3. 文档索引

| 文档 | 内容 |
| --- | --- |
| [01-方案设计.md](./01-方案设计.md) | 总体架构：窗口壳、入口、桌宠渲染层、窗口管理路由 |
| [02-aikk清理清单.md](./02-aikk清理清单.md) | 后端/前端清理文件清单与耦合解除说明 |
| [03-鲸鱼娘移植设计.md](./03-鲸鱼娘移植设计.md) | 资源方案、组件结构、动画状态机、交互矩阵 |
| [04-任务拆解.md](./04-任务拆解.md) | 任务表（产出/依赖/验收判据） |
| [05-二期待办.md](./05-二期待办.md) | 二期已接入项与技术债登记 |
| [06-二期实施记录.md](./06-二期实施记录.md) | 二期（ide 内核接入）实施记录：架构、变更清单、验证 |
| [07-第四组调研-ide模型能力.md](./07-第四组调研-ide模型能力.md) | 第四组可行性调研：ide 用量事件体系评估 |
| [08-第四组实施记录-费用体系.md](./08-第四组实施记录-费用体系.md) | 费用体系实施：价目/聚合/气泡/看板/pill |

## 4. 现状锚点（清理前）

| 位置 | 状态 |
| --- | --- |
| `src/main/utils/aiKK/` | 33 文件，services/stores/types 全量 aikk 后端 |
| `src/main/utils/nodeServer/server/ai/aiKK/` | 60+ 文件，config/chat/deploy/voice/recording/desktop 等路由 handler |
| `src/main/preload.ts` | `AIKK_EVENT_CHANNELS` 7 频道白名单 + `window.electron.aiKK.onEvent` |
| `src/renderer/src/features/kkDesktop/` | 桌宠窗口页面（KKOrb + 工具栏 + 聊天/语音 hooks，全部依赖 aikk 接口） |
| `src/renderer/src/features/wallpaper/components/kk/` | 精灵球组件库（EnhancedDock 复用），KKOrb 内部依赖 aikk API |
| `ControlCenterPopup/useAIKKControlTile.ts:90` | `isOpenClawRunning` 门禁（本次移除的限制点） |
| 开源库 `D:\code\dsh-whale-girl-pet` | `lib/client.js`（宠物渲染状态机）+ `assets/thumb/*.webm`（46+ 动画，约 22MB） |
