# Safari Web Extension 资源目录

> 当前交付**明确不支持 Safari 扩展**。本目录只保存未来接入所需的资料骨架，不参与默认构建、打包与验收。

## 1. 支持范围

| 浏览器 | 当前支持 | 实际形态 |
| --- | --- | --- |
| Chrome | 支持 | `manifest.chrome.json`（MV3），可侧载，`package:extension` 生成 zip |
| Edge | 支持 | 复用 `manifest.chrome.json`（MV3），可侧载 |
| Firefox | 支持 | `manifest.firefox.json`（MV3），临时载入与 AMO 签名链路 |
| Safari | **不支持** | 未接入 Xcode 工程、未提供 App Store 包、未做配对验证 |

以实际代码为准：`src/main/utils/downloadBridge/extensionInstall/types.ts` 的浏览器枚举只有 `chrome`、`edge`、`firefox`；`src/main/utils/downloadBridge/nativeHost/constants.ts` 的原生消息主机清单同样只覆盖这三个浏览器。

Safari 未纳入本次验收，也不在 `DC-ACC-010`、`DC-MIG-091` 的「三浏览器」口径内。发布说明、FAQ、安装向导与界面文案均不得宣称 Safari 受支持。

## 2. 当前未提供的能力

- 没有提交到仓库的 Xcode 工程；`build/safari/` 即使本地生成也属构建产物，不提交。
- 没有 Safari 应用扩展的 `Info.plist`、entitlements、App Group 与应用签名配置。
- 没有 `SafariWebExtensionHandler` 原生处理器，扩展消息无法转交本机回环桥或远程安全桥。
- 没有 App Store 商店包、隐私清单与审核物料。
- 扩展安装器、原生消息主机安装器、远程桥来源校验均未登记 `safari-web-extension://` 来源。

## 3. 与 Chromium/Firefox 的差异

- Safari 通过 Xcode 的 Web Extension 目标加载扩展，源目录仍需兼容的 `manifest.json`。
- Safari 的原生通道使用 `SafariWebExtensionHandler`（原生应用扩展），不使用 Chrome/Firefox 的 Native Messaging 清单目录。
- 因此 `com.yuna.download_host` 的安装流程不适用于 Safari，Safari 端需要单独的原生处理器与本机回环桥对接。
- Chromium 的 `downloads.onDeterminingFilename`、`debugger`、`tabGroups` 等能力在 Safari 上不存在或语义不同，不能直接复用现有接管与 IDE Relay 逻辑。

## 4. 未来接入所需工作

1. **工程转换**：以 `resources/download-extension` 为源执行 `xcrun safari-web-extension-converter`，生成并提交可维护的 Xcode 工程（而非仅保留本地 `build/safari/`）。
2. **清单裁剪**：为 Safari 单独维护 manifest，移除 `nativeMessaging`、`debugger`、`tabGroups` 等不支持项，逐项核对 `downloads`、`webRequest`、`scripting`、权限弹窗与站点授权行为。
3. **原生处理器**：实现 `SafariWebExtensionHandler`，把扩展消息转交本机回环桥；远程模式还需在服务端准入中登记 Safari 扩展来源格式。
4. **下载接管适配**：替换 Chromium 的文件名挂起路径，基于 Safari 可用的下载事件重新实现取消/恢复与失败回退，并补充一次性链接、未知大小与敏感域策略测试。
5. **分发与签名**：补齐 `Info.plist`、entitlements、App Group、应用签名与公证、App Store 隐私清单、商店截图与权限说明。
6. **配对与安全**：扩展安装器增加 Safari 分支，原生主机或回环桥校验 Safari 来源，远程桥 `YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS` 支持对应来源格式。
7. **验证**：在 macOS 真实 Safari 上完成转换工程构建、侧载/商店安装、配对、下载接管与远程任务闭环，并扩展 `test:e2e:extension` 的 Safari 腿。
8. **验收口径**：上述产物与验证齐备后，才可把 Safari 写入支持矩阵并纳入验收；在此之前保持「不支持」。

## 5. 参考

- 通用扩展源码与三浏览器打包：[`resources/download-extension/README.md`](../download-extension/README.md)、[`resources/download-extension/RELEASE.md`](../download-extension/RELEASE.md)
- 发布范围与待接入项：[`docs/download-center-release.md`](../../docs/download-center-release.md)
- 安装与运维边界：[`docs/download-center-operations.md`](../../docs/download-center-operations.md)
