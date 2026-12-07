# 54 · Vendor OSA Rust server 复刻 open-super-agent（v2 架构）

> 状态：设计评审中（待用户确认后进入实施）
> **取代 53 号文档的架构部分**（53 的「TS 通道 + superagent 工单层」不再实施；53 的功能对照表 §三/§四 仍有效，本文引用不重复）
> 参考：`D:\code\open-super-agent`（MIT），osa crate 102 文件 42,887 行 Rust
> 用户已拍板：vendor 整个 osa crate，独立 server 进程，UI 直连

---

## 一、决策与代价（已向用户明示并接受）

| # | 决策 | 内容 |
|---|---|---|
| 1 | 复刻方式 | **vendor OSA 的 `server/crates/osa` 整 crate**（MIT，保留版权头）进 `rust/ide` workspace，不再逐模块重写 |
| 2 | 运行形态 | Electron 主进程**起 `osa-server` 子进程**（`--host 127.0.0.1 --port <动态>`），渲染层 fetch/WebSocket 直连（经 nodeServer 代理一层以便统一鉴权与端口发现） |
| 3 | 电脑控制 | 实现 OSA 的 `computer::Backend` trait → **调用 yuan `rust/ide` natives 既有 Rust 函数**（desktop/control 三平台已齐，146k 行），不搬 OSA 的 Docker/Instabox/Mac-link 后端 |
| 4 | 接受的双体系 | OSA 自带模型设置/记忆/技能/对话/看板，与 IDE 并行两套；**super-agent 是独立子系统**，52 号的 superagent TS 引擎暂为旁路（工单打通见 §六） |
| 5 | 接受的取舍 | 原型（dsh）的 Gate/Mandate/Eval 授权模型暂不生效（OSA 用操作级「先问再做」）；后续渐进替换（B2 预留） |
| 6 | 基础配置打通 | **IDE → OSA 单向打通**：模型提供商/密钥/角色模型映射由 IDE 设置生成 OSA config.yaml（密钥经环境变量注入不落盘）；OSA 设置页改动存 UI 层覆盖其上；**记忆/对话历史保持独立**（窗口不同，用户已接受） |

**明确放弃（相对 53 号）**：superagentChannel 18 路由新契约、superagent 工单层为主干的分层架构、OSA→DTO 类型重写（UI 直连后 OSA types.ts 原样可用）。

---

## 二、总体架构

```
┌─────────────────────────────────────────────────────────────┐
│ harness 窗口（渲染层）                                        │
│  OSA web/src 移植（保留 OSA types.ts / store.ts 结构）        │
│  主题层：OSA CSS 变量 → IDE --void-* 令牌                     │
└──────────────┬──────────────────────────────┬───────────────┘
               │ fetch / WS（osa 协议原样）     │ IDE IPC（仅主题/窗口/互跳）
┌──────────────▼──────────────────────────────▼───────────────┐
│ nodeServer 代理层（薄）：/osa/* → http://127.0.0.1:<port>/*   │
│  端口发现 + 进程守护 + 生命周期（随 IDE 启停）                  │
└──────────────────────────────┬──────────────────────────────┘
                               │ 127.0.0.1:<port>
┌──────────────────────────────▼──────────────────────────────┐
│ osa-server（vendored Rust，42,887 行）                       │
│  axum + WS + 自持 SQLite（data/ 目录）                        │
│  bots/chats/board/memories/tasks/approvals/routines/events   │
│  providers（OpenAI 兼容）/ watchdog / mcp_hub / skills       │
└──────────────┬──────────────────────────────┬───────────────┘
               │ computer::Backend trait       │ 既有 cdp_helper.py
┌──────────────▼───────────────┐  ┌───────────▼───────────────┐
│ 新后端 yuan-natives-backend   │  │ OSA 浏览器控制（保留 Python │
│ （新写 ~500 行 Rust）：       │  │ cdp_helper，随 server 分发）│
│ screenshot/input → 调 yuan    │  └───────────────────────────┘
│ natives desktop 函数          │
│（同 workspace 跨 crate 依赖） │
└──────────────────────────────┘
```

## 三、provider 桥接（基础配置打通，已确认方案）

OSA 配置层原生支持注入（已核实源码）：

- `config.rs`：`OSA_CONFIG` 环境变量指向任意 yaml；`OSA_DATA_DIR` 指向数据目录
- `providers.rs::apply()`：config.yaml 的 providers 段是**基底**，UI 改动覆盖其上
- `providers.rs::api_key()`：先查 vault 再查 `api_key_env` 环境变量

**方案：启动时生成 config.yaml + 环境变量注密钥（OSA 侧零改动）**

```
IDE 设置（ide-async-settings：providers/默认模型）
        │ Electron 主进程：osaConfigBridge（新，~150 行 TS）
        ▼
生成 OSA config.yaml
  providers: ← IDE 模型服务逐条映射（name/title/base_url/preset）
  roles:
    router  ← IDE 默认对话模型
    worker  ← IDE 默认执行模型
    reviewer / filter ← IDE 对应默认
密钥 → OSA_LLM_KEY_<NAME> 环境变量注入（不落盘）
OSA_DATA_DIR → userData/osa（随 IDE 卸载/清理）
        ▼
osa-server 启动读取（config + env 合并，原逻辑不动）
```

| 项 | 方向 | 说明 |
|---|---|---|
| 模型提供商（base_url/key） | IDE → OSA | 生成 providers 段；密钥走环境变量不落盘 |
| 角色模型映射 | IDE → OSA | IDE 默认对话/执行模型 → roles.router/worker |
| OSA 设置页改动 | OSA 内部 | 存 UI 层覆盖 config 基底，两边都能改 |
| 语言/主题 | IDE → OSA UI | UI 移植时替换 CSS 变量段，跟随 IDE 窗口 |
| 记忆/对话历史 | 独立 | 窗口不同，保持隔离（已确认接受） |

**同步机制**：IDE 设置变更 → osaConfigBridge 重写 config.yaml → 调 OSA 既有 `PUT /api/settings` 触发 `settings::apply` 热生效（无需重启子进程）。

## 四、电脑控制后端（新写，唯一的新 Rust）

OSA `computer/base.rs` 定义 `Backend` trait（`status/start/pause/exec/open_vnc`）。新写 `yuan-natives-backend`：

```rust
// rust/ide/crates/osa-yuan-backend/src/lib.rs（新 crate，~500 行）
impl computer::Backend for YuanNativesBackend {
    async fn exec(&self, cmd: ComputerCommand) -> Result<Output, ComputerError> {
        // 截图 → yuan natives desktop::capture
        // 鼠标键盘 → yuan natives desktop::control::{windows,macos,linux}
        // 窗口管理 → yuan natives desktop 窗口枚举
    }
    // open_vnc：不实现（UI 已改为 desktopCapturer 直流，见 §五）
}
```

- 注册进 `computer/mod.rs` 的 backend 选择（`choices` 加一项 `yuan-natives`，设为默认）
- OSA 的 `local.rs`（Docker）/`instabox.rs`（云）**不编译**（feature flag 关闭），`mac.rs/link.rs`（派到 Mac）不编译
- 浏览器控制：保留 OSA 的 `cdp_helper.py`（标准库 Python），随 osa-server 分发；Electron 打包时带上，或 P2 换成调 yuan TS browser 的 IPC（先 Python 后替换）

## 五、UI 移植（相对 53 号大幅简化）

| 项 | 53 号方案 | 本文方案 |
|---|---|---|
| types.ts | 重写为 superagent DTO | **原样复制**（OSA 协议未变） |
| store.ts | 重写为 superagentChannel | **原样复制**，仅改 `api()` base 路径 → `/osa` 前缀 |
| WebSocket | 换轮询 | **原样保留**（osa-server WS 经代理透传） |
| CSS | 全量重写 `--void-*` | 复制后**只改变量定义段**（styles.css 头部 ~30 行映射到 --void-*），类名不动 |
| Computer.tsx | desktopCapturer 重写 | **先原样保留 noVNC**（§四 open_vnc 由 natives 提供截屏 JPEG 流的简化实现，MJPEG over WS）；P2 可换 desktopCapturer |
| 裁剪 | ~2,962 行 | **基本不裁**（Market/Channels/Library 随 server 能力直接可用） |

UI 移植从 53 号的 14–17 人日降到 **6–8 人日**。

## 六、与 superagent 工单层的打通（P3，可选增强，非阻塞）

vendored osa 是完整自治子系统。打通分两步，均不阻塞 UI/电脑控制可用：

1. **单向桥（P3a）**：OSA 任务完成事件 → 转 superagent Trigger（`POST triggers/human` 通道），让 superagent 引擎照常评估建单——OSA 做「对话/派活/看板」前端面，superagent 做授权与执行记账
2. **双向（P3b，远期）**：superagent Ticket 状态回写 OSA 看板卡列

52 号成果不废弃：superagent 引擎继续服务 IDE 主对话侧的既有入口。

## 七、实施阶段

| 阶段 | 内容 | 人日 | 验收 |
|---|---|---|---|
| **V1 vendor 与构建** | osa crate 入 workspace + feature flag 剪掉 local/instabox/mac + cargo check 过 + osa-server 可手动启动 | 4–6 | `cargo build -p osa` 成功；手动 curl /api/bootstrap 通 |
| **V2 进程宿主** | Electron 主进程守护（动态端口/data 目录指向 userData/osa/优雅停机/崩溃重启）+ **osaConfigBridge（IDE 设置 → config.yaml 生成 + 环境变量注密钥 + 热同步）** + nodeServer 代理 + WS 透传 | 5–7 | IDE 启停 osa-server 跟随启停；IDE 改模型设置 OSA 侧热生效；harness 页 WS 实时事件到达 |
| **V3 UI 移植** | OSA web/src 复制 + api base 改造 + CSS 变量段映射 + 明暗主题 | 6–8 | 对话/侧栏/看板/任务右栏可用；双主题截图核对 |
| **V4 电脑后端** | yuan-natives-backend crate + Backend trait 实现 + backend 选择注册 + MJPEG open_vnc 简化实现 | 5–7 | 实时画面显示；鼠标键盘注入经 approval 门控生效 |
| **V5 provider 与数据** | providers 桥接收尾校验（角色映射/密钥注入/热同步边界）+ data 目录迁移 + Python 运行时打包 | 3–5 | OSA 设置页显示 IDE 同款服务；改 IDE 设置 OSA 即时生效；重启数据不丢 |
| **V6 收尾** | 单测（Rust 核 + TS 宿主）+ lint/typecheck/rules:check + 双主题实机 + 打包链路（Python/二进制资源） | 6–8 | 全绿；打包版可运行 |

**合计 29–40 人日**（单人约 6–8 周；2 人并行约 3–4 周）

## 八、风险与边界

| 风险 | 应对 |
|---|---|
| osa crate 依赖 axum 0.8/rmcp 3.11/reqwest 0.13 与 workspace 现有依赖版本冲突 | vendor 为独立特性集：osa 用自己的 Cargo.lock（workspace member 但 `cargo build -p osa` 单独解析）；必要时升级 workspace 现有依赖 |
| `cargo check` 全 workspace 因 osa 变慢/失败 | CI 拆分：osa crate 单独 job；主 workspace 构建不依赖 osa |
| Python 运行时打包（cdp_helper + 应用执行） | Windows 打包内嵌便携 Python（OSA 桌面 App 已有先例）；首版可仅支持浏览器控制（cdp_helper），应用执行降级 |
| 双体系数据孤岛 | §六 P3a 单向桥；设置页「关于」明示两套记忆/模型设置相互独立 |
| 授权模型缺失（Gate/Mandate 不生效） | 用户已接受；OSA 操作级审批（先问再做）作为替代安全边界；B2 渐进替换预留 |
| natives 跨 crate 调用的所有权/异步边界 | natives 函数多为同步阻塞，在 osa 的 tokio 里 `spawn_blocking` 包裹 |
| MJPEG open_vnc 画质/延迟 | 仅作首版；P2 评估 desktopCapturer 直流替换 |
| rules:check 注释溯源禁令 | vendor 代码的中文注释已按本仓风格书写（OSA 原文即中文），保留原注释不加「移植自」表述；LICENSE/版权头保留 MIT 归属 |

## 九、不移植清单（最终版，6 项）

| 项 | 原因 |
|---|---|
| 网页端 / 手机浏览器 | harness 是桌面窗口；osa-server 虽是 HTTP 服务但仅绑 127.0.0.1 进程内使用 |
| iPhone App | 独立客户端 + 推送中转，超纲 |
| 生成视频 | OSA 靠第三方视频 API，无本地后端；接了也只是转发计费 |
| 派任务到你的 Mac | mac.rs/link.rs/agent.rs 不编译；natives 本机后端已覆盖 |
| X / Reddit / 小红书帖子搜索 | 依赖各家 API/登录态，暂缓 |
| （画图/市场/私信/演示录技能/链接卡/推送通知均**已移入可移植**：随 vendored osa 直接可用或经桥接） |

## 十、与既有文档关系

- **53 号**：架构部分由本文取代；其 §三 96 项功能对照表继续作为「功能完整性/操作一致性」的验收清单（级别按本文修正：原 D 中 12 项转 B/C）
- **50–52 号**：harness 既有对话视图/门卡/流式保留在 IDE 主对话侧；OSA UI 是 harness 窗口的新形态，两者并存
- **原型 dsh**：授权模型暂缓生效（本文 §一.5），B2 渐进替换时恢复
