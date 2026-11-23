# Yuna 浏览器扩展发布说明

本目录产出 Chrome/Edge（Chromium MV3）与 Firefox（MV3）两种扩展包，共用同一套源码，仅在清单差异与后台加载方式上区分。

Safari 不在本发布链路内：本目录不生成 Xcode 工程与 App Store 包，Safari 接入工作见 [`resources/safari-web-extension/README.md`](../safari-web-extension/README.md)。

发布产物由 `pnpm run package:extension`（脚本 `scripts/package-download-extension.mjs`）生成，输出到仓库根目录的 `dist-download-extension/`，该目录不入库。

## 构建与产物

```bash
pnpm run build:extension-secure   # 生成 vendor/secure-bridge.js（IIFE）
pnpm run package:extension        # 生成目录、zip、SHA-256 与文件清单
pnpm run verify:extension         # 连续两次打包并校验可复现与干净加载目录
```

打包脚本内置步骤：

1. 先执行安全桥构建，缺失产物时直接失败。
2. 复制 `icons/`、`src/`、`shared/`、`vendor/` 与对应 `manifest.json` 到 `dist-download-extension/chrome`、`dist-download-extension/edge`、`dist-download-extension/firefox`。
3. 生成 `yuna-download-extension-chrome-<版本>.zip`、`yuna-download-extension-edge-<版本>.zip`、`yuna-download-extension-firefox-<版本>.zip`。
4. 校验清单可解析、版本一致、固定扩展 ID 与 `extension-id.json` 一致、清单引用文件齐全、Chrome/Edge/Firefox 差异正确、zip 条目与文件清单一致。
5. 输出包大小、SHA-256、逐文件清单，并写入 `build-report.json`、`version.json`、`SHA256SUMS.txt` 与 `INSTALL.md`。

产物目录示例：

```
dist-download-extension/
├── chrome/                                   # 可侧载目录
├── edge/                                     # 可侧载目录
├── firefox/                                  # 可侧载目录
├── yuna-download-extension-chrome-0.0.3.zip
├── yuna-download-extension-edge-0.0.3.zip
├── yuna-download-extension-firefox-0.0.3.zip
├── INSTALL.md                                # 侧载、固定 ID 与原生主机绑定说明
├── version.json                              # 版本与三浏览器产物索引
├── SHA256SUMS.txt
└── build-report.json
```

每个可侧载目录包含 `manifest.json` 与 `extension-id.json`，`extension-id.json` 记录该形态的固定扩展 ID 与原生主机名。zip 包固定使用 1980-01-01 作为条目时间戳并按码点排序，同一份源码重复打包得到相同字节内容；`SHA256SUMS.txt`、`version.json` 与 `build-report.json` 也只在源码变化时改变。

测试文件、临时文件、源清单副本（`manifest.chrome.json` / `manifest.firefox.json`）、README 与发布说明均不会进入产物；`verify:extension` 会检查干净目录只含 `manifest.json`、`extension-id.json` 与 `icons/`、`src/`、`shared/`、`vendor/`。

`--help` 仅打印用法并以 0 退出；任何校验失败都会打印原因并以非 0 退出。

## 版本清单

扩展版本必须与根 `package.json` 的 `version` 完全一致，任一处不一致时打包脚本会失败。

| 组件 | 版本 / 标识 | 来源 |
| --- | --- | --- |
| 桌面应用 | `0.0.3` | 根 `package.json` |
| Chrome/Edge 扩展 | `0.0.3` | `manifest.chrome.json` |
| Firefox 扩展 | `0.0.3` | `manifest.firefox.json` |
| Firefox 附加组件 ID | `download-bridge@yuna.local` | `manifest.firefox.json` 的 `browser_specific_settings.gecko.id` |
| 原生消息主机名 | `com.yuna.download_host` | 由应用侧安装器写入 |
| Chrome 扩展 ID | `ogfemejcaejnmpkidbcjefgehddmfndh` | `manifest.chrome.json` 的 `key` 固定 |
| Edge 扩展 ID | `ogfemejcaejnmpkidbcjefgehddmfndh` | 与 Chrome 共用 `manifest.chrome.json` 的 `key` |
| Firefox 签名版本 | 待补 | AMO 签名后确定 |

Chrome/Edge 的固定 ID 由 `manifest.chrome.json` 中的 RSA 公钥推导，登记在 `extension-id.json`；打包脚本会重新推导并比对，不一致时直接失败。商店审核通过后以商店条目为准，但侧载、内部解包和 E2E 使用同一个固定 ID。

升级版本时同时修改 `package.json` 与两个清单文件，再执行打包；只改一处会被版本校验拦下。

## 校验和

每次打包都会在 `dist-download-extension/SHA256SUMS.txt` 写入 zip 的 SHA-256，`build-report.json` 记录同样的哈希与逐文件清单。发布时以该次打包生成的值为准。

与 `package.json` 同为 `0.0.3` 的当前源码实测值（仅供核对，重新打包后请以 `SHA256SUMS.txt` 为准）：

| 文件 | SHA-256 |
| --- | --- |
| `yuna-download-extension-chrome-0.0.3.zip` | `43b88f088240d00339208e1d7d3088f39422217dfe22b07a373304c116e82c82` |
| `yuna-download-extension-edge-0.0.3.zip` | `dc7718563c4f5f36bf80d749ba273077f07eeefabecb30f9ed8b6e57d33d31b0` |
| `yuna-download-extension-firefox-0.0.3.zip` | `d1c5c170d290764fe2d2e110f9d1a059b8476a8741c1df22c4d36f0b7de87f73` |

校验命令：

```powershell
# Windows PowerShell
Get-FileHash dist-download-extension/*.zip -Algorithm SHA256
```

```bash
# Linux / macOS
sha256sum -c dist-download-extension/SHA256SUMS.txt
```

`SHA256SUMS.txt` 记录的是开发机打包结果，不代替商店签名；上传前请重新计算并记录本次提交的哈希。

## Chrome / Edge 侧载

1. 执行 `pnpm run package:extension`，确认校验通过。
2. Chrome 打开 `chrome://extensions`，Edge 打开 `edge://extensions`，启用“开发者模式”。
3. 选择“加载已解压的扩展程序”，指向 `dist-download-extension/chrome` 或 `dist-download-extension/edge`（目录内已包含 `manifest.json`）。
4. 在扩展管理页核对显示 ID 为 `ogfemejcaejnmpkidbcjefgehddmfndh`；不一致时以 `dist-download-extension/INSTALL.md` 与 `extension-id.json` 为准并停止发布。
5. 在 Yuna 下载中心「扩展集成」生成配对码，打开扩展弹窗完成配对；若使用原生消息主机，先在应用侧安装主机并填写上述固定扩展 ID。
6. 固定 ID 由清单公钥决定，移动解包目录或更换机器后保持不变；商店版本以商店条目 ID 为准。

## Chrome / Edge 商店提交

1. 注册 Chrome Web Store / Microsoft Edge Add-ons 开发者账号（账号凭据不入库）。
2. 新建条目，上传 `dist-download-extension/yuna-download-extension-chrome-<版本>.zip`。
3. 按商店表单填写用途说明，并针对以下权限给出理由：
   - `debugger`、`tabs`、`tabGroups`、`scripting`、`<all_urls>`：IDE 浏览器控制与页面操作。
   - `downloads`：接管、取消与恢复浏览器下载。
   - `cookies`：仅在用户授权可选站点权限后读取下载地址 Cookie。
   - `nativeMessaging`：连接由桌面应用安装的原生消息主机。
   - `webRequest`：只读观察媒体清单响应。
4. 上传商店要求的截图、图标与隐私说明；声明扩展需配合桌面应用使用，原生主机由应用安装。
5. 审核通过后记录条目 ID/产品 ID，并完成“原生主机 ID 绑定待办”。
6. 使用商店返回的签名包重新记录哈希；本仓库脚本不会生成商店签名。

## Firefox 侧载

1. 执行 `pnpm run package:extension`。
2. 打开 `about:debugging#/runtime/this-firefox`，选择“临时载入附加组件”。
3. 选择 `dist-download-extension/firefox/manifest.json`。
4. 临时载入在重启后失效，正式分发必须使用 AMO 签名版本。

## Firefox（AMO）提交

1. 注册 AMO 开发者账号（账号凭据不入库）。
2. 上传 `dist-download-extension/yuna-download-extension-firefox-<版本>.zip`。
3. `vendor/secure-bridge.js` 是压缩后的 IIFE 产物，需按 AMO 要求提交构建说明：源码位于 `src/shared/secureBridge/`，构建命令为 `pnpm run build:extension-secure`。
4. 说明扩展需配合桌面应用的原生消息主机使用，并列出 `downloads`、`webRequestBlocking`、`nativeMessaging` 等权限用途。
5. 签名通过后记录签名版本与哈希，并按 AMO 要求选择分发方式（推荐 unlisted 或 self-distribution，视实际渠道而定）。

## 原生主机 ID 绑定

扩展已在 `shared/native-client.js` 中固定主机名 `com.yuna.download_host`，主机侧只接受清单登记的扩展来源。

- Chrome/Edge：使用固定 ID `ogfemejcaejnmpkidbcjefgehddmfndh`，原生主机清单写入 `allowed_origins: ["chrome-extension://ogfemejcaejnmpkidbcjefgehddmfndh/"]`。
- Firefox：原生主机清单的 `allowed_extensions` 使用 `download-bridge@yuna.local`。
- 应用侧安装器在安装原生主机时校验来源清单与令牌，不内置商店 ID；侧载与外部分发沿用固定 ID。
- 商店条目 ID、AMO 签名版本、隐私政策地址与商店截图在提交时补齐并记录到发布记录中；商店审核通过后以商店条目 ID 为准。

缺少原生主机登记时扩展仍可通过 HTTP/WS 回环桥使用，但原生消息通道不可用。

## E2E 前置条件

扩展端到端测试入口为：

```bash
pnpm test:e2e:extension
```

运行条件：

- 已安装 Chromium/Chrome、Edge、Firefox，或通过 `YUNA_E2E_CHROMIUM_EXECUTABLE`、`YUNA_E2E_EDGE_EXECUTABLE`、`YUNA_E2E_FIREFOX_EXECUTABLE` 指定可执行文件。
- 测试会拉起 `pnpm start:debug:extension`（CDP 9224 / Inspector 9231，用户数据目录位于 `node_modules/.cache`）。
- 本地桥需要允许私网与回环地址：`YUNA_DOWNLOAD_BRIDGE_ALLOW_PRIVATE=1`。
- 可选开关：`YUNA_E2E_EXTENSION_BROWSERS=chromium,edge,firefox`、`YUNA_E2E_HEADLESS=1`、`YUNA_E2E_NATIVE_HOST=1`（启用原生主机安装/卸载功能腿）、`YUNA_E2E_SCENARIOS=<场景 ID>`。
- 默认从 `resources/download-extension` 源码暂存；`pnpm run test:e2e:extension:packaged`（等价 `--packaged` 或 `YUNA_E2E_EXTENSION_PACKAGE=1`）会先执行 `package:extension`，再从 `dist-download-extension` 的干净目录加载，并核对浏览器实际扩展 ID 与固定 ID 一致。
- 发布前使用 `pnpm run verify:extension` 校验两次打包字节一致与干净加载目录，再对 zip 做一次真实侧载冒烟。
- 测试产物写入 `node_modules/.cache/yuna-e2e/`，失败时保留报告与证据。

当前开发环境未安装浏览器，本轮未执行浏览器 E2E；发布前必须在具备浏览器的环境补跑，并额外验证侧载 zip、原生主机绑定与配对流程。

## 发布前检查清单

- [x] `pnpm run build:extension-secure` 通过，`vendor/secure-bridge.js` 已更新。
- [x] `pnpm run package:extension` 通过，版本与 `package.json` 一致。
- [x] `pnpm run verify:extension` 通过，两次打包 SHA-256 一致且加载目录干净。
- [x] `dist-download-extension/SHA256SUMS.txt`、`version.json`、`build-report.json` 与 `INSTALL.md` 已归档到发布记录。
- [ ] 三个 zip 均完成真实侧载冒烟（Chrome、Edge、Firefox）。
- [ ] 原生主机 `allowed_origins` / `allowed_extensions` 与固定扩展 ID 一致（Jest 已覆盖固定 ID 与来源绑定，未实机安装）。
- [ ] 商店截图、隐私说明、权限理由、隐私政策地址已准备（凭据不入库）。
- [ ] `pnpm test:e2e:extension` 在具备浏览器的环境通过。

## 本机验收记录（2026-11-20）

- `pnpm run package:extension` 与 `pnpm run verify:extension` 通过；两次独立打包 SHA-256 一致：
  - Chrome：`43b88f088240d00339208e1d7d3088f39422217dfe22b07a373304c116e82c82`
  - Edge：`dc7718563c4f5f36bf80d749ba273077f07eeefabecb30f9ed8b6e57d33d31b0`
  - Firefox：`d1c5c170d290764fe2d2e110f9d1a059b8476a8741c1df22c4d36f0b7de87f73`
- 固定扩展 ID：Chrome/Edge `ogfemejcaejnmpkidbcjefgehddmfndh`；Firefox `download-bridge@yuna.local`。
- 扩展打包、原生主机身份/清单/安装、来源校验与提交通道 Jest 通过；真实浏览器安装与原生消息配对未执行。
