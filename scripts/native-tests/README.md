# 原生测试脚本说明（Bluetooth / WLAN）

本目录提供基于 Node 的原生能力测试脚本，用于快速验证蓝牙与 WLAN 的 N-API 导出。所有脚本仅在 Windows 平台有效。

## 准备工作

- 安装依赖：`npm run install:all`
- 生成原生模块：
  - 配置：`npm run gyp-configure`
  - 编译：`npm run gyp-rebuild`
- 说明：脚本会优先通过 `bindings('web-manage-pci')` 加载原生模块，并内置 `src/build/Release/web-manage-pci.node` 回退路径。

## Bluetooth 测试脚本

- 入口：`node scripts/native-tests/bluetooth.js <command> [options]`
- 命令：
  - `scan`：扫描并返回已配对与新发现设备。
  - `scan-stream`：使用流式回调逐个输出发现的设备，返回本次回调次数。
  - `info --id <deviceId>`：返回指定设备的简要信息。
  - `connect --id <deviceId>`：尝试连接设备。
  - `disconnect --id <deviceId>`：断开设备连接。
  - `connected`：返回当前已连接的蓝牙设备列表。

说明：`scan` 即“查询周围蓝牙设备”（包含已配对与未配对设备）。

### 返回字段说明

- 设备对象（BluetoothDeviceBrief）：
  - `id`：系统设备 Id（Windows AEP 格式）。
  - `name`：设备显示名称。
  - `address`：设备地址（经典蓝牙为 MAC，BLE 设备可能为空或不同格式）。
  - `isPaired`：是否已配对。
  - `isConnected`：是否当前连接。
  - `kind`：设备分类，可能值：`audio`（音频/耳机）、`input`（外设/键鼠）、`other`。仅对已配对设备返回。

- 扫描结果（BluetoothScanResult）：
  - `paired`：`BluetoothDeviceBrief[]`，已配对设备。
  - `newDevices`：`BluetoothDeviceBrief[]`，未配对或新发现设备。

- 连接结果（BluetoothConnectResult）：
  - `ok`：调用是否成功。
  - `paired`：设备是否处于已配对状态（可能在连接前已配对）。
  - `isConnected`：连接结果（连接成功为 `true`）。
  - `status`：状态信息字符串（如 `connected`、`alreadyConnected`、`notPaired`、`failed` 等）。

- 断开结果（BluetoothDisconnectResult）：
  - `ok`：调用是否成功。
  - `status`：状态信息字符串。

### 示例

```
node scripts/native-tests/bluetooth.js scan
node scripts/native-tests/bluetooth.js scan-stream
node scripts/native-tests/bluetooth.js connected
```

输出示例：

```
{
  "paired": [
    {
      "id": "Bluetooth#Bluetooth...",
      "name": "Xiaomi 开放式耳机",
      "address": "9c:49:52:db:09:c2",
      "isPaired": true,
      "isConnected": true,
      "kind": "audio"
    }
  ],
  "newDevices": []
}
```

```
node scripts/native-tests/bluetooth.js connect --id "<deviceId>"
```

输出示例：

```
{ "ok": true, "paired": true, "isConnected": true, "status": "connected" }
```

## WLAN 测试脚本

- 入口：`node scripts/native-tests/wlan.js <command> [options]`
- 命令：
  - `scan [--raw | --aggregate]`：扫描并返回附近网络列表；`--aggregate`（默认）按 SSID 聚合展示，`--raw` 输出原始列表（可能含重复 SSID）。
  - `scan-stream [--raw | --aggregate] [--onlyDisconnected true|false]`：以流式方式逐个输出网络；支持原始/聚合模式；可选仅输出未连接网络。
  - `info --ssid <ssid>`：返回指定 SSID 的网络信息（若存在已保存配置也会体现）。
  - `connect --ssid <ssid> [--password <pwd>] [--autoConnect true|false]`：连接指定网络；可传入密码及自动连接开关。
  - `disconnect`：断开当前 WLAN 连接。
  - `connected`：返回当前已连接的 WLAN 网络（按 SSID 聚合）。

说明：`scan` 即“查询周围 WLAN 网络”，支持原始与聚合两种输出模式：

### 模式说明（WLAN 扫描）

- `--aggregate`（默认）：按 `ssid` 聚合网络；优先选择已连接项作为代表，否则选择信号最强项；合并分组内的 `hasProfile`、`hasSavedPassword` 等状态；代表项保留 `bssid`、`interfaceDescription`、`bssType`、`centerFrequencyMHz`、`channel` 等区分信息。
- `--raw`：输出原始扫描结果（一条记录对应一个原生可用网络项），可能出现同名 SSID 的重复条目（例如同时存在“已连接+有配置”的项与“纯扫描”的项）。

### 返回字段说明

- 网络对象（WlanNetwork）：
  - `ssid`：网络 SSID。
  - `signalQuality`：信号质量（0–100）。
  - `rssiDbm`：RSSI（dBm，负值，通常在 -30 到 -90 之间）。
  - `band`：频段（`2.4GHz` | `5GHz` | `6GHz`），由中心频率推断。
  - `securityEnabled`：是否启用安全（加密）。
  - `isConnected`：是否当前连接到该网络。
  - `hasProfile`：是否存在已保存的连接配置文件。
  - `autoConnect`：是否设置为自动连接（基于已保存配置）。
  - `hasSavedPassword`：是否保存过密码（仅在有配置文件时可能出现）。
  - `profileName`（可选）：配置文件名称。
  - `savedPassword`（可选）：已保存的密码（如果可用）。
  - `bssid`（可选）：接入点 BSSID（AP 的 MAC）。
  - `interfaceDescription`（可选）：网络接口描述。
  - `bssType`（可选）：BSS 类型（`infrastructure`、`independent`、`any`）。
  - `centerFrequencyMHz`（可选）：中心频率（MHz）。
  - `channel`（可选）：信道（含 2.4/5/6GHz 映射）。

- 扫描结果（WlanScanResult）：
  - `networks`：`WlanNetwork[]`，扫描到的网络列表。

- 连接结果（WlanConnectResult）：
  - `ok`：调用是否成功。
  - `isConnected`：连接是否成功。
  - `status`：状态信息字符串（如 `connected`、`profileCreated`、`authFailed`、`notFound` 等）。

- 断开结果（WlanDisconnectResult）：
  - `ok`：调用是否成功。
  - `status`：状态信息字符串。

### 示例

```
# 聚合（默认）
node scripts/native-tests/wlan.js scan

# 强制聚合
node scripts/native-tests/wlan.js scan --aggregate

# 原始结果（不聚合）
node scripts/native-tests/wlan.js scan --raw

# 流式输出（聚合，默认）
node scripts/native-tests/wlan.js scan-stream

# 流式输出（原始）
node scripts/native-tests/wlan.js scan-stream --raw

# 流式输出仅未连接网络（聚合或原始均可）
node scripts/native-tests/wlan.js scan-stream --onlyDisconnected true

# 查询当前已连接的网络（聚合）
node scripts/native-tests/wlan.js connected
```

```
node scripts/native-tests/wlan.js connect --ssid "<ssid>" --password "<pwd>" --autoConnect true
```

输出示例：

```
{ "ok": true, "isConnected": true, "status": "connected" }
```

## 注意事项

- 平台限制：目前仅支持 Windows。
- 原生模块：若加载失败，请执行 `npm run install:all`、`npm run gyp-configure`、`npm run gyp-rebuild`。
- 运行环境：脚本为 Node 运行环境，不依赖 Electron 主进程；仅用于验证原生导出与数据结构。

### 进阶：扫描行为配置（环境变量 / 应用级）

- `WLAN_ACTIVE_SCAN`：是否主动触发活动扫描（默认 `1`，设为 `0` 可关闭）。
- `WLAN_SCAN_ATTEMPTS`：活动扫描触发次数（默认 `1`）。
- `WLAN_SCAN_DELAY_MS`：每次触发后等待毫秒数（默认 `600`）。
- `WLAN_SCAN_WARMUP_MS`：在首次获取列表前的预热延迟毫秒数（默认 `0`）。
- `WLAN_ENABLE_BACKGROUND_SCAN`：尝试开启后台扫描（默认 `0`，设为 `1` 尝试开启；可能因系统策略而无效）。

此外，原生模块提供应用级配置函数，可在运行时覆盖上述环境变量（含预热延迟）：

- `wlanSetScanConfig({ activeScan?, attempts?, delayMs?, warmupDelayMs?, enableBackground? })`
  - `activeScan`：布尔，启用/禁用主动扫描。
  - `attempts`：数字，主动扫描尝试次数（最小 1）。
  - `delayMs`：数字，主动扫描间隔毫秒（最小 0）。
  - `warmupDelayMs`：数字，首次获取列表前的预热延迟毫秒数（最小 0）。
  - `enableBackground`：布尔，启用后台扫描。
  - 返回 `true` 表示设置成功。

**你也可以在 watch 前调用一次 scan 用作“初始状态”，然后把后续 watch 的变化事件与初始快照合并，得到更稳定、完整的设备视图。**

示例：

```
node scripts/native-tests/wlan.js config --activeScan false --attempts 2 --delayMs 300 --warmupDelayMs 1000 --enableBackground true
```
