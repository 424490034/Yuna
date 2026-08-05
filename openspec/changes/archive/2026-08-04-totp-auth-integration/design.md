# TOTP 鉴权集成 — 架构设计

<!--
archived-with: 2026-08-04-totp-auth-integration
status: archived
-->

## 整体架构

```
                            ┌─────────────────────────────────────┐
                            │          Express 路由层              │
                            │                                     │
 外部设备                     │  /api/*       → localNetworkCheck    │
 (浏览器)                     │  /public-api/* → totpGateway        │
    │                        │  /manage/*     → totpGateway        │
    │                        │  /manage-api/* → totpGateway        │
    │                        │  /auth/totp/*  → 无中间件（免鉴权）   │
    ▼                        └─────────────────────────────────────┘
┌──────────┐                              │
│ 访问请求  │                              ▼
└────┬─────┘                    ┌──────────────────────┐
     │                          │   totpGateway 中间件   │
     │                          │                      │
     │                          │ 1. 内网 IP？→ 直接放行 │
     │                          │ 2. 有有效 Cookie？→ 放行│
     │                          │ 3. 鉴权路由？→ 放行    │
     │                          │ 4. 否则 → 重定向/401   │
     │                          └──────────────────────┘
     │                                      │
     ├────────── 未鉴权 ────────────────────┤
     │                                      ▼
     │                           ┌──────────────────────┐
     │                           │   /totp-login 页面     │
     │                           │  输入 6 位 TOTP 码    │
     │                           │  POST /auth/validate  │
     │                           └──────────────────────┘
     │                                      │
     │                                      ▼
     │                           ┌──────────────────────┐
     │                           │  TOTP 验证通过        │
     │                           │  Set-Cookie 令牌      │
     │                           │  重定向回原始页面      │
     │                           └──────────────────────┘
     │
     └────────── 已鉴权 ────────────────────→ 正常访问页面
```

## 核心组件

### 1. totpGateway 中间件 (`middleware/totpGateway.ts`)

```typescript
function totpGateway(req, res, next) {
  // 1. 内网 IP 检查（复用 ipaddr.js 逻辑）
  if (isInternalIP(req)) return next()

  // 2. Cookie 检查
  const token = req.cookies['totp_session']
  if (token && sessionManager.validate(token)) return next()

  // 3. 鉴权路由放行
  if (req.path.startsWith('/auth/totp/') || req.path === '/totp-login')
    return next()

  // 4. 未鉴权
  if (req.accepts('html')) return res.redirect('/totp-login')
  return res.status(401).json({ code: 'TOTP_REQUIRED', message: '需要 TOTP 验证' })
}
```

### 2. TOTP 管理器 (`server/auth/totpManager.ts`)

支持多用户独立绑定，每个绑定有独立 Secret 和用户标签。

| 方法 | 说明 |
|------|------|
| `createBind(label)` | 创建新绑定：生成 Secret + URI + 二维码，状态为 `pending`（未确认） |
| `verifyBind(bindId, token)` | 验证绑定码，确认后标记为 `active` |
| `findBindByToken(token)` | 遍历所有 active 绑定，验证 TOTP 码，返回匹配的绑定 |
| `getBinds()` | 获取所有绑定列表 |
| `deleteBind(bindId)` | 删除绑定 |
| `getStatus()` | 查询绑定总数和启用状态 |

**绑定数据结构：**

```typescript
type TotpBind = {
  id: string;           // UUID
  label: string;        // 用户标签（如"张三"、"手机"）
  secret: string;       // Base32 编码
  status: 'pending' | 'active';  // pending = 未验证, active = 已验证启用
  createdAt: string;
};
```

### 3. Session 管理器 (`server/auth/sessionManager.ts`)

参考 DLNA 遥控器 `sessionManager.ts` 模式，Session 关联到具体绑定：

| 属性 | 值 |
|------|-----|
| Token 格式 | `crypto.randomBytes(32).toString('hex')`（64 位 hex）|
| 存储方式 | 内存 Map |
| TTL | 6 小时 |
| Cookie 名 | `totp_session` |
| Cookie 属性 | httpOnly, SameSite=Lax, Path=/ |
| 重放保护 | 每个绑定独立跟踪最后成功时间步 |
| 绑定关联 | Session 携带 `bindId`，可追踪哪个用户访问 |

### 4. TOTP 路由 (`router/auth/totp.ts`)

#### 管理端点（内部访问，受 localNetworkCheck 保护）

| 端点 | 方法 | 说明 |
|------|------|------|
| `/auth/totp/bind` | POST | 创建新绑定（生成 Secret + 二维码，返回 `pending` 状态绑定） |
| `/auth/totp/bind/verify` | POST | 验证绑定码，确认后标记为 `active` |
| `/auth/totp/binds` | GET | 获取所有绑定列表 |
| `/auth/totp/bind/:id/delete` | POST | 删除指定绑定 |

#### 验证端点（公开，不经过 totpGateway）

| 端点 | 方法 | 说明 |
|------|------|------|
| `/auth/totp/validate` | POST | 外部访问验证 TOTP 码，遍历所有 active 绑定匹配，颁发 Cookie |
| `/auth/totp/status` | GET | 查询是否有 active 绑定 |

### 5. 数据存储

```typescript
// StoreStorageKey 新增
TotpBindsStore = 'TOTP_BINDS_STORE'

// 存储结构：绑定数组
type TotpStorage = {
  binds: TotpBind[];
};

// 示例
{
  binds: [
    {
      id: 'a1b2c3d4-...',
      label: '张三',
      secret: 'JBSWY3DPEHPK3PXP',
      status: 'active',
      createdAt: '2026-08-04T10:00:00Z'
    },
    {
      id: 'e5f6g7h8-...',
      label: '手机',
      secret: 'KZUWQ4BTHBXXG3A',
      status: 'pending',
      createdAt: '2026-08-04T10:05:00Z'
    }
  ]
}
```

## 路由注册变更

```typescript
// 当前（src/main/utils/nodeServer/index.ts）
app.use('/api', localNetworkCheck, registerRouter(router))
app.use('/public-api', localNetworkCheck, registerPublicRouter(router))
// /manage 和 /manage-api 无中间件

// 变更后
app.use('/api', localNetworkCheck, registerRouter(router))                    // 不变
app.use('/public-api', totpGateway, registerPublicRouter(router))             // 替换
app.use('/manage', totpGateway, serveManagePage)                              // 新增
app.use('/manage-api', totpGateway, registerManageApiRoutes)                  // 新增
// /auth/totp/* 和 /totp-login 不经过 totpGateway
```

## 安全设计

| 措施 | 说明 |
|------|------|
| Secret 加密存储 | 存入 Electron Store（系统级加密） |
| Cookie httpOnly | 防止 XSS 窃取 |
| Cookie SameSite=Lax | 防止 CSRF |
| timingSafeEqual | Session token 验证使用恒定时间比较 |
| 重放保护 | 跟踪最后成功的时间步，拒绝同一时间步的重复令牌 |
| 速率限制 | TOTP 验证端点限制 5 次/10 分钟 |
| 重启后失效 | Session 内存存储，重启后所有 session 自动失效 |
| 先验证再启用 | 绑定 TOTP 时必须先输入有效码确认，避免用户扫描失败被锁定 |

## 依赖

- `otplib` ^13.4.1 — TOTP 生成/验证/URI 生成
- `qrcode` ^1.5.4 — 二维码生成（DataURL 格式）
- `@types/qrcode` — 类型定义