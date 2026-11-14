# Flatpak 原生消息主机伴生包

面向 Flatpak/沙箱发行版的下载接管方案骨架。沙箱内的应用无法直接写入宿主的浏览器清单目录，因此需要把原生消息主机作为独立伴生包安装到宿主用户目录。

## 组成

- `scripts/package-flatpak-native-host.mjs`：把 `resources/native-host/` 的资源整理为伴生包目录。
- 伴生包输出目录：`release/flatpak-native-host/`。
- 伴生包内脚本：
  - `yuna-native-host.sh`：POSIX 启动器，调用宿主 `node` 运行 `host.mjs`。
  - `install-host.sh` / `install.mjs`：写入 Chrome、Edge、Firefox 清单与 `host-config.json`。
  - `uninstall-host.sh` / `uninstall.mjs`：移除上述清单。

## 生成

```bash
node scripts/package-flatpak-native-host.mjs
```

可选压缩：

```bash
tar -czf release/yuna-flatpak-native-host.tar.gz -C release flatpak-native-host
```

## 宿主安装

扩展 ID 通过环境变量传入，未传值的 Chromium 浏览器会跳过：

```bash
YUNA_CHROME_EXTENSION_ID=<chrome-id> \
YUNA_EDGE_EXTENSION_ID=<edge-id> \
YUNA_FIREFOX_EXTENSION_ID=download-bridge@yuna.local \
sh release/flatpak-native-host/install-host.sh
```

清单写入位置：

- Chrome：`$XDG_CONFIG_HOME/google-chrome/NativeMessagingHosts/`
- Edge：`$XDG_CONFIG_HOME/microsoft-edge/NativeMessagingHosts/`
- Firefox：`$HOME/.mozilla/native-messaging-hosts/`

卸载：

```bash
sh release/flatpak-native-host/uninstall-host.sh
```

## 限制与未验证项

- 伴生包需要宿主已安装 `node`（>= 24），Flatpak 内的应用与宿主不共享运行时。
- Flatpak 应用本身无法探测伴生包是否安装成功；浏览器侧的原生通道可用性以扩展实测为准。
- 伴生包未覆盖系统级 `/etc/opt/...` 清单目录，也未实现 Chrome/Edge 的系统级注册（仅用户级目录）。
- 未在真实 Flatpak 环境中做端到端验证，仅验证打包产物结构与脚本逻辑。

## package.json 片段

```json
{
  "scripts": {
    "package:flatpak:host": "node scripts/package-flatpak-native-host.mjs"
  }
}
```

另需在 `build.linux.extraResources` 中按发行方式选择是否附带 `release/flatpak-native-host/`，或在 CI 中单独上传该目录。
