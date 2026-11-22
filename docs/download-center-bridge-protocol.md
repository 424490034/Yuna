# 本地下载桥安全协议

本文描述桌面端与浏览器扩展之间的本地 WebSocket 桥安全协议。实现以代码与测试为准；协议只接受本文定义的安全版本，不提供明文回退。

## 1. 传输与版本

| 项目 | 值 |
| --- | --- |
| 传输 | `ws://127.0.0.1:<port>/ws` |
| 子协议 | `yuna-download-bridge.v2` |
| 握手版本 | `protocolVersion: 2` |
| 旧子协议 | `yuna-download-bridge.v1` 明确拒绝 |
| 帧上限 | 单帧 256 KiB |
| 鉴权超时 | 10 秒 |

- 升级请求必须携带 `Origin`、合法 `Host`、扩展来源格式与 v2 子协议；v1 请求返回 `403`，并带 `X-Yuna-Bridge-Error: legacy-protocol-rejected`。
- 配对请求必须携带扩展 ID、安装标识与 `Origin`：Chrome/Edge 仅接受 32 位 `[a-p]`，Firefox 来源与扩展 ID 均必须为标准 UUID 且二者相等，清单 ID 不能作为本地桥身份。缺少身份字段的旧客户端返回 `EXTENSION_REJECTED`/`ORIGIN_REJECTED`，不静默放行。
- 认证完成前只接受文本握手帧；认证完成后只接受 MBP1 二进制帧。任何旧 `auth { token }` 明文帧返回关闭原因 `legacy-protocol-rejected`，不会降级为明文。

## 2. 会话密钥协商

本地桥沿用一次性配对流程签发令牌，但 WebSocket 不传输令牌明文：

1. 扩展发送 `secureHello`，携带 `clientId` 与 `protocolVersion: 2`。
2. 服务端校验客户端、扩展来源与失败次数，返回 `secureChallenge`，包含每次连接新生成的 32 字节随机 `pairNonce` 与服务实例标识。
3. 双方以 `tokenHash = SHA-256(token)` 作为 SPAKE2 口令标量输入，使 `w = scrypt(tokenHash, PROTOCOL_ID ‖ 派生标签 ‖ pairNonce)`。
4. 交换 `securePakeA` / `securePakeB` 的 edwards25519 份额；双方计算转录哈希 `TT`，派生确认键与配对流量密钥。
5. 扩展发送 `secureConfirmA`；服务端常量时间校验后返回 `secureConfirmB`。此后进入 MBP1 加密通道。

令牌与 `tokenHash` 均不出现在握手帧中；抓包只能看到份额、随机 nonce 与确认值，无法复用令牌。每次连接使用新的 `pairNonce`，因此每次连接得到不同的流量密钥。

失败处理：

- 错误确认值、未知客户端、来源不一致分别返回稳定关闭原因 `authentication-failed`、`credentials-rejected`、`origin-rejected`。
- 同一客户端在 60 秒内累计 5 次失败后返回 `too-many-failures`；成功后清空计数。
- 挑战在 10 秒后过期，返回 `challenge-expired`。

## 3. MBP1 AEAD 信封

认证完成后的每一帧使用 AES-256-GCM：

```text
magic(4)="MBP1" | version(1) | direction(1) | epoch(2)
| seq(8) | timestampMs(8) | nonce(12) | ciphertext | tag(16)
```

- `direction`：`1` 客户端到服务端，`2` 服务端到客户端；方向不一致直接拒绝。
- `epoch`：当前密钥批次，预留给后续轮换；当前连接固定为 `1`。
- `seq`：每个方向独立、从 `0` 开始、严格连续；重复、跳号或乱序帧一律视为重放并关闭连接。
- `timestampMs`：发送时刻，接收端允许 ±120 秒偏移；超窗直接拒绝。
- `nonce`：每帧 12 字节随机数。
- AAD：完整 36 字节头部 ‖ `SHA-256(clientId)`，把帧头与客户端身份一起纳入认证。

所有大端整数写入头部；认证失败不会推进接收序号。

## 4. 密钥轮换与断开

- 单方向帧数达到上限（默认 2^24）时，服务端在响应发送后以 `rekey-required` 关闭；扩展重新握手会因新的 `pairNonce` 得到全新流量密钥。
- 撤销客户端时服务端以 `client-revoked` 关闭全部连接，不发送明文的 `revoked` 帧。
- 同一客户端重新连接时，旧连接以 `replaced` 关闭。
- 大连接异常统一通过稳定关闭原因暴露，客户端据此决定重连或停止。

## 5. 关闭原因

| 关闭码 | 原因 | 含义 |
| --- | --- | --- |
| 4008 | `auth-timeout` | 鉴权超时 |
| 4101 | `invalid-handshake` | 握手帧或状态不合法 |
| 4102 | `envelope-violation` | MBP1 格式、序号、时间戳或认证失败 |
| 4103 | `origin-rejected` | 扩展来源与配对记录不一致 |
| 4104 | `credentials-rejected` | 客户端不存在或未配对 |
| 4105 | `authentication-failed` | PAKE 确认值不匹配 |
| 4106 | `challenge-expired` | 握手挑战过期 |
| 4107 | `legacy-protocol-rejected` | 旧协议或明文帧 |
| 4108 | `rekey-required` | 达到密钥帧上限，需要重新握手 |
| 4109 | `client-revoked` | 客户端已撤销 |
| 4110 | `unsupported-protocol-version` | 握手版本不受支持 |
| 4111 | `too-many-failures` | 失败次数过多 |

## 6. 远程桥 attestation

远程桥（`/bridge/pair`）在来源白名单、扩展 ID 绑定与升级限流之上支持可选 attestation。只有服务端配置了受信密钥时才启用；未配置时沿用既有校验，`/api/bridge/status` 与 `/bridge/discovery` 明确返回 `attestation.enabled=false`。

配置项：

- `YUNA_REMOTE_EXTENSION_ATTESTATION_PUBLIC_KEYS`：逗号分隔的 `keyId=base64url(32 字节 Ed25519 原始公钥)`。
- `YUNA_REMOTE_EXTENSION_ATTESTATION_SHARED_SECRET`：逗号分隔的 `keyId=base64url(至少 32 字节)`，用于 HMAC-SHA256。
- 两种密钥可同时配置；配置后 `pairHello` 必须携带 `attestation`，不会回退到无签名模式。

`pairHello` 新增可选字段：

```json
{
  "type": "pairHello",
  "protocolVersion": 1,
  "browser": "chromium",
  "claimedExtensionId": "<来源主机>",
  "clientInstallationId": "<安装标识>",
  "attestation": {
    "algorithm": "ed25519",
    "keyId": "primary",
    "timestampMs": 1700000000000,
    "signature": "<base64url>"
  }
}
```

签名载荷按以下顺序以 `\n` 连接，扩展端与测试共用同一规范：

```text
yuna-extension-attestation.v1
nonce=<本次 /bridge/nonce 签发的 nonce>
origin=<已验证扩展 Origin>
extensionId=<来源主机扩展 ID>
timestampMs=<毫秒时间戳>
```

服务端校验顺序为：来源与扩展 ID 绑定、签名算法与密钥、nonce 签发记录与重放墓碑、时间窗（±120 秒）、签名。失败返回 `pairError`：`attestationRequired`、`attestationInvalid`、`attestationExpired`、`attestationReplayed`、`attestationRateLimited`，未知密钥与伪造签名不会静默降级。失败按来源每分钟 5 次触发 30 秒锁定，并写入脱敏结构化日志。

验收边界：服务端签名、nonce 重放/过期、来源与 ID 绑定、未配置降级、失败限流均有自动化测试；真实浏览器扩展签名接入与生产密钥联调仍需在发布前于实机完成（当前保留待办）。

## 7. 验收边界

- 自动化覆盖：握手成功、错误密钥、MBP1 加解密与篡改、重放、时间戳过期、帧上限换钥、撤销断开、旧子协议拒绝。
- 真实桌面端与 Chrome/Edge/Firefox 扩展的实机联调尚未在本变更中执行；发布前需在明暗主题无关的桌面环境完成一次配对、提交、撤销与旧扩展拒绝验证。
