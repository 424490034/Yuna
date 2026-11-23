# Yuna 浏览器扩展安装与加载

本文件由 `pnpm run package:extension` 生成，版本 `__VERSION__`。产物目录已按固定公钥绑定扩展 ID，重新打包或更换机器后 ID 不变。

## 固定身份

| 项目 | 值 |
| --- | --- |
| Chrome/Edge 扩展 ID | `__CHROME_ID__` |
| Firefox 附加组件 ID | `__FIREFOX_ID__` |
| 原生消息主机名 | `com.yuna.download_host` |

Chrome/Edge 的扩展 ID 由 `manifest.json` 的 `key` 固定；原生消息主机清单的 `allowed_origins` 必须写入 `chrome-extension://__CHROME_ID__/`。

## Chrome / Edge 侧载

1. 打开 `chrome://extensions` 或 `edge://extensions`，启用开发者模式。
2. 选择“加载已解压的扩展程序”，指向 `dist-download-extension/chrome` 或 `dist-download-extension/edge`。
3. 在扩展管理页核对外显 ID 与上表一致；不一致时停止发布并重新打包。
4. 在 Yuna 下载中心「扩展集成」安装原生主机，浏览器扩展 ID 填写上表值，再完成配对。

## Firefox 临时加载

1. 打开 `about:debugging#/runtime/this-firefox`。
2. 选择“临时载入附加组件”，选中 `dist-download-extension/firefox/manifest.json`。
3. 原生主机清单的 `allowed_extensions` 使用上表的 Firefox ID。
4. 临时载入重启后失效，正式分发需使用 AMO 签名版本。

## 校验

```bash
pnpm run verify:extension
```

该命令连续两次打包到独立临时目录，比较 zip 与 `SHA256SUMS.txt` 的 SHA-256，并校验清单、固定扩展 ID、版本与文件清单一致。发布记录以本次 `dist-download-extension/SHA256SUMS.txt` 为准。
