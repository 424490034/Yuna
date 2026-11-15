# Safari Web Extension 资源目录

本目录存放 Safari 侧 Web Extension 与原生处理器的打包资源骨架。当前尚未纳入默认构建，也未生成 Xcode 工程。

## 与 Chromium/Firefox 的差异

- Safari 通过 Xcode 的 Web Extension 目标加载扩展，源目录仍需兼容的 `manifest.json`。
- Safari 的原生通道使用 `SafariWebExtensionHandler`（原生应用扩展），不使用 Chrome/Firefox 的 Native Messaging 清单目录。
- 因此 `com.yuna.download_host` 的 macOS 清单安装流程不适用于 Safari，Safari 端应优先使用本机回环桥。

## 转换方式

先准备可被转换的扩展源目录（将 Chromium 清单复制为 `manifest.json`）：

```bash
xcrun safari-web-extension-converter resources/download-extension \
  --project-location build/safari \
  --app-name Yuna \
  --bundle-identifier org.erb.yuna.safari
```

转换会在 `build/safari/` 生成 Xcode 工程。该目录属于构建产物，不提交。

## 待补充资源

- `SafariWebExtensionHandler` 原生处理器实现（负责把扩展消息转交本机回环桥）。
- Safari 应用扩展的 `Info.plist` 与 entitlements。
- App Store 分发所需的隐私描述与权限说明。

## 未验证项

- 未在真实 Safari / macOS 环境中验证转换结果与原生处理器。
- 未验证 Safari 对 `nativeMessaging` 权限声明的处理，转换后需要按 Xcode 工程提示裁剪。
