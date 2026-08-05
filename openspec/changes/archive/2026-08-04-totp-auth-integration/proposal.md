## Why

Yuna 目前的外部访问控制完全依赖 IP 范围检查（`localNetworkCheck` 中间件），仅允许内网私有 IP 访问，外网 IP 直接返回 403。这限制了用户在外网环境下通过浏览器访问软件的管理页面、DLNA 投屏、文件共享等功能。需要引入 Google Authenticator TOTP 鉴权机制，让外部设备能够通过一次性验证码安全访问，同时保留内网直连的便利性。

## What Changes

- **新增 TOTP 鉴权系统**：在 Electron 主进程中集成 TOTP（Time-based One-Time Password）功能，支持 Google Authenticator 绑定
- **新增 totpGateway 中间件**：替换现有纯 IP 限制策略，对外网访问进行 TOTP 鉴权，内网 IP 直接放行
- **新增 Session 管理**：TOTP 验证通过后颁发 httpOnly Cookie（6小时有效期），后续请求自动携带
- **新增 TOTP 设置流程**：Electron 内部系统设置页面提供 TOTP 绑定配置（生成密钥、展示二维码、验证确认）
- **新增 TOTP 登录页面**：外部访问未鉴权时重定向到轻量 TOTP 登录页
- **保护范围**：`/manage` 管理页面、`/manage-api` 管理 API、`/public-api` 公开 API

## Capabilities

### New Capabilities
- `totp-auth`: TOTP 鉴权能力，包括 Secret 生成/管理、验证码校验、Session 令牌颁发与验证、中间件网关

### Modified Capabilities
<!-- 无现有 spec 变更 -->

## Impact

- **新增依赖**：`otplib`（TOTP 生成/验证）、`qrcode`（二维码生成）
- **新增文件**：
  - `src/main/utils/nodeServer/middleware/totpGateway.ts` — TOTP 网关中间件
  - `src/main/utils/nodeServer/server/auth/totpManager.ts` — TOTP 核心逻辑
  - `src/main/utils/nodeServer/router/auth/totp.ts` — TOTP 路由 handler
  - `src/main/utils/nodeServer/views/totp-login.pug` — TOTP 登录页模板
- **修改文件**：
  - `src/main/utils/nodeServer/index.ts` — 替换路由中间件
  - `src/main/utils/nodeServer/consts/router.ts` — 新增枚举值
  - `src/main/utils/nodeServer/router/index.ts` — 注册新 handler
  - `src/main/consts/index.ts` — 新增存储键
- **后端先行，前端暂缓**：TOTP 设置的前端 UI 页面后续设计