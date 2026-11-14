# 下载插件市场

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

每个一级子目录代表一个官方插件包。`plugin.json` 使用与外部下载插件相同的清单格式（`apiVersion: 2`），可包含声明式规则或 QuickJS 沙箱脚本入口。

当前内置示例：

- `yuna.github-date-tag`：为 `github.com` 下载文件名追加当天日期，模板 `{name}-{date}.{ext}`。

## 2. 扫描规则

市场扫描实现位于 `src/main/utils/downloadPlugins/marketplace.ts`。

- 目录优先级：
  1. `process.resourcesPath/resources/download-plugins/official`（打包环境，存在时优先）
  2. `process.cwd()/resources/download-plugins/official`（开发环境回退）
- 仅扫描官方目录的一级子目录，不递归。
- 每个子目录必须包含 `plugin.json`，并使用现有外部插件清单校验器解析；清单中的 `id`、`version`、`hooks`、`rules`、`permissions` 等规则与外部插件完全一致。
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

## 5. 后续远程市场扩展点

当前实现只覆盖随包分发的官方插件。后续接入远程市场时可在保持现有安装/更新接口不变的前提下扩展：

- 市场扫描层新增远程索引源，例如 `GET /marketplace/index.json`，将远程条目映射为同一 `DownloadPluginMarketplaceItem` 结构。
- 为条目补充来源字段（官方内置、远程 URL、镜像），下载到暂存目录后仍交由现有安装逻辑验签与安装。
- 引入增量更新检查、版本通道（stable/beta）、下载缓存与失败重试。
- 远程索引需要自身签名或 HTTPS 加固，防止索引被篡改后引导安装恶意包。
- 渲染侧可增加来源筛选、搜索、排序与详情页，复用当前市场卡片和 `--dl-*` 主题令牌。
