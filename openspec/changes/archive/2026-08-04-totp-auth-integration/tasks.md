# 任务清单

## 后端实现

### 基础设施

- [x] 安装依赖：`pnpm add otplib qrcode` 和 `pnpm add -D @types/qrcode`
- [x] 新增 `StoreStorageKey.TotpBindsStore` 枚举值

### TOTP 核心逻辑

- [x] 创建 `server/auth/totpManager.ts`：
  - 多绑定管理：createBind、verifyBind、findBindByToken、getBinds、deleteBind
  - 绑定结构：id、label、secret、status（pending/active）
  - 基于 `otplib` 实现 TOTP 验证
  - 重放保护（每个绑定独立跟踪最后成功时间步）
  - 外部验证时遍历所有 active 绑定匹配

### Session 管理

- [x] 创建 `server/auth/sessionManager.ts`：
  - Token 生成（`crypto.randomBytes(32)`）
  - 内存 Map 存储，Session 关联 bindId
  - 6 小时 TTL 过期
  - `timingSafeEqual` 验证
  - 续期/吊销

### TOTP 路由

- [x] 新增 `NodeIPCServerUrl` 枚举值（bind/bindVerify/binds/bindDelete/validate/status）
- [x] 创建 `router/auth/totp.ts` 路由 handler
- [x] 注册到 `LogicStrategyPattern`

### TOTP 网关中间件

- [x] 创建 `middleware/totpGateway.ts`：
  - 内网 IP 检测
  - Cookie 验证
  - 鉴权路由放行
  - 页面请求重定向 / API 请求 401

### 路由注册变更

- [x] 修改 `nodeServer/index.ts`：
  - `/public-api/*` 替换为 `totpGateway`
  - `/manage` 和 `/manage-api/*` 添加 `totpGateway`
  - `/auth/totp/*` 和 `/totp-login` 免鉴权

### TOTP 登录页面

- [x] 创建 `totpLoginPage.ts` 内嵌 HTML 登录页（零新增依赖）

## 验证

- [x] TypeScript 类型检查通过（EXIT 0）