# CUA 原生产物准备与 helper 签名

## 产物准备

- 统一脚本：`node scripts/prepare-cua-artifacts.mjs [--arch x64|arm64] [--force] [--optional]`
- 检查内容：`resources/binaries/<platform>-<arch>/` 下的共享纹理插件、平台 provider helper、动画 helper、应用捕获 helper、MCP 入口是否存在，构建记录与二进制摘要是否一致，平台字段是否匹配，以及源码时间戳相对 `.cua-artifacts-stamp.json` 是否更新。
- 缺失、摘要不一致或源码更新时，串行执行 `build-cua-native.mjs` → `build-cua-helpers.mjs` → `stage-cua-artifacts.mjs`，完成后写入构建时间戳。
- `pnpm run dev`、`pnpm run start` 与 `scripts/start-debug.mjs`（含 `start:debug` / `start:debug:ide` / `start:debug:extension`）启动前会自动执行 `--optional` 检查；缺少构建工具链导致构建失败时输出告警，并以缺少原生产物的降级状态继续启动。
- 手动准备与强制重建分别使用 `pnpm run prepare:cua-artifacts` 与 `node scripts/prepare-cua-artifacts.mjs --force`。
- 打包流程仍由 `scripts/package-timer.mjs` 严格串行构建，失败即中断打包。

## Windows helper 签名

构建脚本 `scripts/build-cua-helpers.mjs` 会对以下可执行文件执行 Authenticode 签名，并同步刷新构建记录中的 `sha256` 与 `cua-helper.json` 的 `signing` 字段：

- `cua-windows/dsh-cua-windows.exe`
- `cua-animations/dsh-cua-animator.exe`
- `cua-app-cast/dsh-app-cast-helper.exe`

支持的环境变量：

| 变量 | 说明 |
|---|---|
| `CUA_WIN_SIGN_CERT`（或 `WIN_CSC_LINK` / `CSC_LINK`） | PFX 证书文件路径 |
| `CUA_WIN_SIGN_PASSWORD`（或 `WIN_CSC_KEY_PASSWORD` / `CSC_KEY_PASSWORD`） | PFX 密码，可留空 |
| `CUA_WIN_SIGN_THUMBPRINT` | 证书存储中的证书指纹，与 PFX 二选一 |
| `CUA_WIN_SIGN_TIMESTAMP_URL` | 时间戳服务地址，默认 `http://timestamp.digicert.com` |
| `CUA_WIN_SIGNTOOL` | 自定义 `signtool.exe` 路径；缺省自动查找 Windows SDK |

未配置证书时 helper 保持 `unsigned`，构建输出显式告警且不阻断开发；配置后若签名失败则中断构建。

## macOS helper 签名与公证

- 签名身份解析沿用 `CSC_NAME` / `APPLE_SIGNING_IDENTITY` / `CUA_MAC_SIGN_IDENTITY` / 钥匙串发现；未配置或显式为 `-`（ad-hoc）时降级 ad-hoc 并输出告警。
- 公证在 Developer ID 签名后按环境变量启用，支持以下三选一：
  - `APPLE_KEYCHAIN_PROFILE`
  - `APPLE_ID` + `APPLE_APP_SPECIFIC_PASSWORD`（或 `APPLE_ID_PASS`）+ `APPLE_TEAM_ID`
  - `APPLE_API_KEY` + `APPLE_API_KEY_ID` + `APPLE_API_ISSUER`
- 流程：`ditto` 压缩应用包 → `xcrun notarytool submit --wait` → `xcrun stapler staple` → `xcrun stapler validate`，装订票据后按新内容摘要重新登记 `current.json` 与应用包目录。
- 未配置公证凭据或凭据不完整时输出告警并跳过公证；ad-hoc 签名不提交公证。macOS 原生构建与实机验收仍需在 Mac 环境执行。

## 验证

```bash
pnpm exec jest scripts/__tests__/cua-native-build-plan.test.js scripts/__tests__/cua-artifacts-prepare.test.js --runInBand
```
