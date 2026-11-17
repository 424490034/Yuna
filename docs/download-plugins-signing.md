# 下载插件签名与可信来源

下载插件只维护 Yuna 自有生态：清单只识别 `engines.yuna`，包格式为目录或 ZIP 容器（`.zip` / `.yunaext`），不读取其他下载器的引擎标识、握手或包约定。签名用于确认插件包来源可信且内容未被篡改，并与包摘要配合使用：

- `plugin.sig` 只包含签名元数据，不参与包摘要计算。
- 包摘要覆盖插件包内除 `plugin.sig` 外的全部文件。
- 签名载荷固定为以下字段顺序，双方不得调整：

```json
{
  "schema": "yuna-download-plugin-signature-v1",
  "keyId": "yuna-official-2026-01",
  "id": "example.plugin",
  "version": "1.0.0",
  "digest": "<sha256>"
}
```

## 1. 签名文件格式

插件包根目录新增 `plugin.sig`：

```json
{
  "version": 1,
  "algorithm": "ed25519",
  "keyId": "yuna-official-2026-01",
  "signature": "<base64-ed25519-signature>"
}
```

- `version` 固定为 `1`。
- `algorithm` 固定为 `ed25519`。
- `signature` 为 64 字节 Ed25519 签名的 Base64。
- `keyId` 必须在可信密钥列表中存在。

## 2. 可信密钥

内置可信公钥位于 `resources/download-plugins/trusted-keys.json`，随安装包复制到 `resources/download-plugins/trusted-keys.json`：

```json
{
  "version": 1,
  "keys": [
    {
      "keyId": "yuna-official-2026-01",
      "algorithm": "ed25519",
      "publicKey": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n"
    }
  ]
}
```

私钥不得提交到仓库，应存放在密钥管理系统或受控构建环境中。每个密钥可附带可选生命周期字段：

```json
{
  "keyId": "yuna-official-2026-07",
  "algorithm": "ed25519",
  "publicKey": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n",
  "notBefore": "2026-07-01T00:00:00.000Z",
  "notAfter": "2028-06-30T23:59:59.000Z"
}
```

- `notBefore` 之前、`notAfter` 之后或达到 `revokedAt` 的密钥不再通过验签，分别返回 `expired` 或 `revoked`。
- 轮换时先加入新 `keyId` 并让新旧密钥重叠，再发布新签名包；旧包全部升级后把旧密钥写入 `revokedAt`。
- 信任锚只读；打包环境不读取环境变量或 cwd，轮换必须通过发布新版本完成。

## 3. 签名命令

```bash
# 先校验清单与包内容
pnpm run plugin:validate -- --dir ./path/to/plugin

# 为已解包的插件目录生成 plugin.sig
pnpm run plugin:sign -- --dir ./path/to/plugin --key ./private-key.pem --key-id yuna-official-2026-01

# 再生成可复现的 .yunaext（或 --zip）
pnpm run plugin:package -- --dir ./path/to/plugin --out ./dist/example.yunaext
```

签名与打包工具只读取 `plugin.json` 的 `id`、`version` 与规范化文件清单，不执行插件代码；`.git`、`node_modules`、测试文件、开发私钥与可信密钥文件会被排除，`plugin.sig` 不参与摘要。

生成新的密钥对：

```bash
pnpm run plugin:keygen -- --out ./secure-output --key-id yuna-official-2026-01
```

该命令会生成 `private-key.pem` 与 `trusted-keys.json`；只把公钥文件合并进仓库资源，私钥应移入安全存储。开发环境可用 `--trusted-keys ./secure-output/trusted-keys.json` 验证自签包。

## 4. 校验策略

- 新安装和更新外部插件默认必须提供有效签名。
- 已安装的历史未签名插件在启动同步时仍可加载，诊断会标记为 `Unsigned`，便于逐步迁移。
- 已签名插件在启动同步时会重新验签；签名缺失、签名无效、密钥不受信任、密钥已撤销/过期或包内容被篡改都会拒绝加载并写入 `lastError`。
- 诊断签名状态包含 `verified`、`missing`、`invalid`、`untrusted`、`revoked`、`expired`、`error`，UI 分别展示对应文案。
- 内置插件不使用外部签名校验。
- 签名校验不能替代最小权限原则；插件能力声明、QuickJS 沙箱与 HTTP 私网拦截仍然生效。
- 清单出现非 `yuna` 引擎字段或非 Yuna 包扩展名时直接拒绝，不提供字段别名或静默降级；Headless 返回 `PLUGIN_ENGINE_UNSUPPORTED`，桌面端返回明确提示。

## 5. 当前边界

- 在线市场已支持可选远程 HTTPS 索引，见 [下载插件市场](./download-plugins-marketplace.md)；市场索引与插件包共用密钥生命周期，撤销后缓存也会验签失败。
- 私有市场通过 `YUNA_PLUGIN_MARKET_URL` 或 `marketplace-source.json` 指向自有 HTTPS 索引；离线场景可用 `pnpm run plugin:market:verify` 校验后，再执行 `pnpm run plugin:market:import` 导入本地缓存。
- 签名验证与文件读取之间仍存在本地 TOCTOU 窗口；高安全场景应结合操作系统文件权限与受控安装目录。
- 已安装历史未签名插件不会被强制删除，后续可通过重新签名安装包完成迁移。
