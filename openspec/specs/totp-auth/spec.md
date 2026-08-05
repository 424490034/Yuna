# TOTP 鉴权能力规格

## 概述

提供基于 Google Authenticator 兼容的 TOTP 鉴权能力，用于外部局域网访问 Yuna 软件时的身份验证。

## 功能需求

### FR-1: 多 TOTP 绑定管理

- 支持创建多个独立 TOTP 绑定，每个绑定有独立 Secret
- 每个绑定包含用户标签（如"张三"、"手机"），便于区分
- 绑定状态：`pending`（已生成未验证）→ `active`（已验证可用）
- 绑定必须先验证再启用（用户扫码后输入验证码确认），防止用户扫描失败被锁定
- 支持删除绑定
- 绑定持久化存储到 Electron Store

### FR-2: TOTP 验证码校验

- 支持验证用户输入的 6 位 TOTP 验证码
- 兼容 Google Authenticator 默认参数：SHA1、6 位数字、30 秒周期
- 支持 ±1 时间步（30 秒）的时钟漂移容差
- 实现重放保护：同一时间步的验证码不可重复使用

### FR-3: Session 令牌管理

- TOTP 验证通过后颁发 Session 令牌，关联到对应的绑定 ID
- 令牌格式：64 位 hex 字符串（`crypto.randomBytes(32)`）
- 令牌有效期：6 小时
- 令牌存储：内存 Map（重启后自动失效）
- 令牌传递：httpOnly Cookie（`totp_session`）
- 外部验证时遍历所有 active 绑定，匹配任一即通过

### FR-4: totpGateway 访问控制

- 内网 IP（私有/环回/唯一本地/链路本地）直接放行
- 外网 IP 携带有效 Cookie 放行
- 外网 IP 无 Cookie 的页面请求重定向到 `/totp-login`
- 外网 IP 无 Cookie 的 API 请求返回 401
- TOTP 鉴权相关路由（`/auth/totp/*`、`/totp-login`）免鉴权

### FR-5: 二维码生成

- 支持生成 `otpauth://totp/` URI
- 支持生成二维码 DataURL（用于 Electron 内部页面展示）
- URI 包含 Issuer（Yuna）、绑定标签（label）

## 非功能需求

- TOTP 验证端点实施速率限制：5 次/10 分钟
- Session 令牌验证使用 `crypto.timingSafeEqual` 防止时序攻击
- TOTP 绑定必须先验证再启用，防止用户扫描失败被锁定
- 支持恢复方案：禁用 TOTP 后重新绑定

## 外部接口

### POST /auth/totp/bind
创建新绑定，生成 Secret + 二维码，返回 `pending` 状态绑定（仅内部访问可用）。

### POST /auth/totp/bind/verify
验证绑定码，确认后标记为 `active`（仅内部访问可用）。

### GET /auth/totp/binds
获取所有绑定列表（仅内部访问可用）。

### POST /auth/totp/bind/delete
删除指定绑定（body 传 bindId，仅内部访问可用）。

### POST /auth/totp/validate
外部访问验证 TOTP 码，遍历所有 active 绑定匹配，成功则颁发 Cookie。

### GET /auth/totp/status
查询是否有 active 绑定。
