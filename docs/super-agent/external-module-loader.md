# Super Agent 外部模块加载器（实施记录）

## 交付结构

- Rust 源码与模块构建：`D:\code\me\yuna-platform-rust\superAgent`；
- 构建产物：`D:\code\me\yuna-platform-rust\build\superAgent`（模块根目录，含清单、签名与 `bin/`）；
- 独立模块清单：`super-agent-module.json`；签名：`super-agent-module.sig.json`；
- 受信公钥：`resources/super-agent/trusted-keys.json`（开发公钥 `yuna-super-agent-dev-20261220`，生产发布前替换）。

## 宿主实现

- 共享契约：`src/shared/superAgent/contracts.ts`、`validation.ts`；
- 模块解析：`SuperAgentModuleResolver.ts`（清单、Ed25519、sha256、符号链接与路径边界）；
- 配置与进程守护：`SuperAgentConfigStore.ts`、`SuperAgentService.ts`、`SuperAgentServiceRuntime.ts`；
- 管理路由：`/super-agent/module/{snapshot,select,clear,start}`；
- 文件夹选择 IPC：`super-agent:module:pick-folder`；
- Super Agent 窗口门控：`src/renderer/packages/osa/src/components/SuperAgentModuleGate.tsx`，在 OSA App 挂载前处理未配置/校验中/启动中/失败/重试。

## 生命周期

- 未配置模块时，启动任务只初始化加载器，不启动 osa-server；
- 已配置模块时按保存的文件夹解析并启动，启动前会走配置桥与 `OSA_IDE_BRIDGE_*` 注入；
- 每次启动生成 `SUPER_AGENT_HOST_TOKEN`，osa-server 仅接受带 `x-yuna-host-token` 的请求；
- nodeServer `/osa` HTTP 与 WebSocket 代理会注入该令牌；
- `rust/osa` 已从本工作树删除；旧的 `build-osa-server.mjs`、`build-open-agent-docs.mjs` 与打包引用已移除，历史仍保留在 Git 历史。

## 已验证

- `superAgent` 独立 release 构建成功，签名模块通过真实解析器与公钥校验；
- 构建出的模块启动 `/api/bootstrap` 成功，无令牌返回 401；
- 新增 resolver/config/service 单测通过，类型检查与 ESLint 通过。
- 隔离调试实例（`start:debug:ide` 的 Vite 直接启动，端口 5391/9333/9340，独立 userData）实机验证：
  - 未配置时 Super Agent 窗口实际渲染加载门控；
  - 通过窗口内加载 API 选择 `yuna-platform-rust/build/superAgent` 后状态变为 `ready`，门控卸载并挂载 OSA App；
  - 清除配置后立即回到未配置门控，后端进程停止；
  - 尚未用系统文件夹选择框的点击流程完成验收（API 选择已验证）。

## 验收说明

- 已在隔离实例验证 Super Agent 窗口的未配置门控、通过加载器 API 选择模块、ready 后进入 OSA、清除配置后回到未配置；系统文件夹选择对话框的点击流程尚未实机点验；
- 明暗主题与按钮 loading/防重尚未完整实机验收；
- `superAgent` 的 Rust board 测试有 3 个既有失败（依赖缺失的仓库根 `config.yaml`），与迁移无关；
- `build/localModels` 与 `build/superAgent` 已并列生成：前者含 release `yuna-local-llm.exe` 与已签名的 local-llm 清单，后者含 release `osa-server.exe`、`open-agent-docs.exe` 与已签名的 super-agent 清单。
- `pnpm run package:test`（win32-x64）成功：生成 `release/build/Yuna_Setup_0.0.5.exe`；打包后的 `resources/resources/super-agent/trusted-keys.json` 存在；旧 `osa-server.exe` / `open-agent-docs.exe` 不在安装包中；总耗时 14 分 40 秒。
