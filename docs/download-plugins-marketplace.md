# 下载插件市场

市场只分发 Yuna 自有生态插件。插件清单只识别 `engines.yuna`，包格式固定为目录或 ZIP 容器（`.zip` / `.yunaext`，根目录包含 `plugin.json` 与 `plugin.sig`）；不提供其他下载器的索引格式、插件包格式或握手别名。

## 1. 官方插件目录结构

官方插件随安装包分发，目录结构如下：

```
resources/download-plugins/
├── trusted-keys.json              # 可信 Ed25519 公钥
└── official/
    └── github-date-tag/
        ├── plugin.json            # 插件清单（市场扫描必需）
        └── plugin.sig             # 安装时必需，签名后生成
```

每个一级子目录代表一个官方插件包。`plugin.json` 使用与外部下载插件相同的 Yuna 清单格式（`apiVersion: 2`），只接受 `engines.yuna`，可包含声明式规则或 QuickJS 沙箱脚本入口。

当前内置示例：

- `yuna.github-date-tag`：为 `github.com` 下载文件名追加当天日期，模板 `{name}-{date}.{ext}`。

## 2. 扫描规则

市场扫描实现位于 `src/main/utils/downloadPlugins/marketplace.ts`。

- 目录优先级：
  1. `process.resourcesPath/resources/download-plugins/official`（打包环境，存在时优先）
  2. `process.cwd()/resources/download-plugins/official`（开发环境回退）
- 仅扫描官方目录的一级子目录，不递归。
- 每个子目录必须包含 `plugin.json`，并使用现有外部插件清单校验器解析；清单中的 `id`、`version`、`hooks`、`rules`、`permissions` 等规则与外部插件完全一致。
- `engines` 只允许 `yuna`；出现其他引擎字段（例如其他下载器的引擎标识）时整条清单被拒绝，不提供别名或静默兼容。
- 非法包不会中断整体扫描：跳过该目录并写入 `warnings`，包含路径与原因。
- 路径安全：
  - 返回的 `packagePath` 始终是扫描得到的绝对路径。
  - 只接受位于官方根目录内的路径，越界路径写入 `warnings`。
  - 跳过符号链接目录，避免通过链接读取官方目录之外的内容。
  - 重复插件标识只保留首个条目，后续条目写入 `warnings`。
- 已安装状态：通过当前下载插件注册表读取 `installedVersion`；若市场版本高于已安装版本，则 `updateAvailable` 为 `true`。
- 扫描结果类型：`DownloadPluginMarketplaceItem`、`DownloadPluginMarketplaceWarning`、`DownloadPluginMarketplaceResult`，定义在 `marketplaceTypes.ts`。

## 3. 签名要求

市场扫描不要求插件已签名，因此可以展示尚未完成签名的开发中插件；实际安装仍复用现有安装逻辑，并强制执行签名校验：

- 安装时必须存在 `plugin.sig`，且签名状态为 `verified`。
- 签名算法为 Ed25519，公钥通过 `resources/download-plugins/trusted-keys.json` 分发。
- 签名负载包含插件 `id`、`version` 与包摘要，任何文件变更都会导致校验失败。
- 新官方插件发布前必须使用官方私钥签名：

```bash
node scripts/sign-download-plugin.mjs --dir resources/download-plugins/official/<plugin-dir> --key <official-private-key.pem> --key-id <key-id>
```

私钥不得提交到仓库；`plugin.sig` 由发布流程生成并随包分发。

## 4. 安装与更新流程

1. 渲染侧通过 `useDownloadPluginMarketplace` 请求市场列表。
2. 主进程路由 `POST /aria2/plugins/marketplace` 扫描官方目录，返回 `{ items, warnings }`。
3. 用户点击安装或更新后，渲染侧复用现有安装/更新接口：
   - 安装：`POST /aria2/plugins/install`，请求体 `{ sourcePath: item.packagePath }`。
   - 更新：`POST /aria2/plugins/update`，请求体 `{ id: item.id, sourcePath: item.packagePath }`。
4. 主进程安装逻辑会复制插件目录、计算摘要、校验签名、写入安装记录并注册插件。
5. 安装或更新成功后，渲染侧同时刷新市场、已安装插件列表与诊断信息。

不新增独立安装逻辑，市场仅作为官方插件包的发现与入口层。

## 5. 远程市场

远程市场是独立的 HTTPS 静态索引，不与随包官方市场混用。市场源保存在 `userData/download-plugins/marketplace-source.json`，索引缓存保存在同目录的 `marketplace-cache.json`。

也可以用环境变量固定市场源（优先于本地文件）：`YUNA_PLUGIN_MARKET_URL`、`YUNA_PLUGIN_MARKET_CHANNEL=stable|beta`。

索引格式：

```json
{
  "schemaVersion": 1,
  "plugins": [
    {
      "id": "example.plugin",
      "name": "Example Plugin",
      "version": "1.0.1",
      "description": "Example description",
      "author": "Example",
      "tags": ["beforeCreate"],
      "homepage": "https://example.com/plugin",
      "channel": "stable",
      "engines": { "yuna": ">=1.0.0" },
      "package": {
        "url": "https://example.com/plugin-1.0.1.yunaext",
        "sha256": "<64位sha256>",
        "size": 12345
      }
    }
  ]
}
```

约束：

- 索引与包地址仅允许 HTTPS；索引上限 4 MiB、15 秒超时、ETag/304、6 小时 TTL。
- 包上限 5 MiB，最多 5 次 HTTPS 重定向；下载后必须同时匹配 `size` 与 `sha256`。
- 包仍必须包含有效 `plugin.sig`，安装/更新复用现有 `readPluginPackage` 与签名校验。
- 更新强制要求索引版本高于已安装版本；安装已存在插件会被拒绝。
- `stable` 源只展示 stable 条目；`beta` 源展示 stable + beta。
- 条目支持 `revoked: true`，已撤销条目在 UI 中禁用安装。
- 条目 `engines` 只允许 `yuna`；出现其他引擎字段或缺少 `yuna` 时整份索引解析失败，不降级为宿主默认版本。
- 远程包下载后仍按 Yuna 清单、包摘要与签名校验；索引与包不承诺兼容其他下载器的插件包。

路由：

- `POST /aria2/plugins/marketplace/source`：读写 `{ url, channel }`。
- `POST /aria2/plugins/marketplace/remote`：读取远程条目与状态。
- `POST /aria2/plugins/marketplace/remote/install`：`{ id }`。
- `POST /aria2/plugins/marketplace/remote/update`：`{ id }`。

渲染侧在插件页提供“远程插件市场”区块、市场源 URL/渠道设置、安装与更新按钮；安装/更新期间按钮保持 loading 并禁止并发操作。

## 6. 插件开发入口

- 已提供 `tools/download-plugin-sdk` TypeScript API 与 `tools/plugin-cli` 工具链，支持 `init/validate/package/sign/keygen`；第三方可按 [插件 SDK 与工具链](./download-plugins-sdk.md) 创建、校验、签名与打包插件。
- 本地安装来源只接受插件目录、`.zip` 或 `.yunaext`；官方市场来源为安装包内 `resources/download-plugins/official`，远程市场来源为用户配置的 HTTPS 索引。
- 信任锚：官方插件使用 `resources/download-plugins/trusted-keys.json` 中的 Ed25519 公钥，签名载荷绑定 `keyId + id + version + digest`；远程市场索引复用同一密钥生命周期，`notBefore`/`notAfter`/`revokedAt` 失效后索引与缓存均拒绝。
- 离线市场：先导出索引原文、`.sig` 与可信密钥文件，执行 `pnpm run plugin:market:verify -- <index> --signature <index.sig> --trusted-keys <keys.json>` 校验；通过后执行 `pnpm run plugin:market:import -- <index> --signature <index.sig> --trusted-keys <keys.json> --url <https://私有市场索引> --data-dir <插件数据目录>` 写入 `marketplace-source.json` 与 `marketplace-cache.json`。
