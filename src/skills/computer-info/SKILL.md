---
name: computer-info
description: |
  获取当前电脑的硬件和系统信息，包括CPU、内存、电池、系统、显卡、网络、磁盘、BIOS、主板等。通过调用本地 publicRouter API 获取数据，支持自定义查询配置。当用户询问电脑配置、硬件信息、系统信息、设备信息时使用此技能。
---

# 电脑信息查询

通过本地 publicRouter API 获取电脑硬件和系统信息。

## 何时使用

- 用户询问"我的电脑配置是什么"
- 用户想了解 CPU、内存、显卡、电池等硬件信息
- 用户需要查看系统版本、制造商、型号等信息
- 用户需要获取网络接口、磁盘布局等信息
- 需要诊断硬件问题或查看设备状态

## API 端点

```
POST http://127.0.0.1:14520/public-api/public/computer/basicsInfo
GET  http://127.0.0.1:14520/public-api/public/computer/basicsInfo
```

## 默认查询

不传参数时，返回基础硬件概要信息：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/computer/basicsInfo \
  -H "Content-Type: application/json" \
  -d '{}'
```

默认返回字段：

- `system`: 制造商(manufacturer)、型号(model)、版本(version)
- `cpu`: 品牌(brand)
- `memLayout`: 制造商(manufacturer)、大小(size)
- `battery`: 最大容量(maxCapacity)、型号(model)、制造商(manufacturer)、电压(voltage)

## 自定义查询

通过 `siConfig` 参数自定义查询范围，使用 `systeminformation` 库的 `si.get()` 配置格式：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/computer/basicsInfo \
  -H "Content-Type: application/json" \
  -d '{
    "siConfig": {
      "cpu": "manufacturer,brand,speed,cores",
      "system": "manufacturer,model,version,serial",
      "mem": "total,free,used",
      "osInfo": "platform,distro,release,arch",
      "graphics": "controllers"
    }
  }'
```

## 支持的查询类别

| 类别键              | 说明         | 常用字段示例                                             |
| ------------------- | ------------ | -------------------------------------------------------- |
| `system`            | 系统信息     | manufacturer, model, version, serial, uuid               |
| `bios`              | BIOS信息     | vendor, version, releaseDate                             |
| `baseboard`         | 主板信息     | manufacturer, model, version, serial                     |
| `cpu`               | CPU信息      | manufacturer, brand, speed, cores, physicalCores         |
| `cpuCache`          | CPU缓存      | l1d, l1i, l2, l3                                         |
| `cpuCurrentSpeed`   | CPU当前频率  | avg, min, max, cores                                     |
| `cpuTemperature`    | CPU温度      | main, cores, max                                         |
| `graphics`          | 显卡信息     | controllers, displays                                    |
| `mem`               | 内存使用     | total, free, used, active, available                     |
| `memLayout`         | 内存条信息   | manufacturer, size, type, clockSpeed                     |
| `diskLayout`        | 磁盘布局     | type, name, size, vendor                                 |
| `blockDevices`      | 块设备       | name, type, fsType, mount, size                          |
| `fsSize`            | 文件系统大小 | fs, type, size, used, available, mount                   |
| `networkInterfaces` | 网络接口     | iface, type, ip4, ip6, mac, speed                        |
| `networkStats`      | 网络统计     | iface, rx_sec, tx_sec, rx_bytes, tx_bytes                |
| `battery`           | 电池信息     | hasBattery, cycleCount, isCharging, percent, maxCapacity |
| `osInfo`            | 操作系统     | platform, distro, release, arch, hostname                |
| `usb`               | USB设备      | id, name, type, manufacturer                             |
| `bluetoothDevices`  | 蓝牙设备     | device, name, type                                       |
| `processes`         | 进程列表     | all, running, sleeping, list                             |
| `versions`          | 软件版本     | kernel, openssl, node, npm, git, shell                   |
| `time`              | 时间信息     | current, uptime, timezone                                |
| `uuid`              | UUID         | os, hardware                                             |
| `currentLoad`       | 当前负载     | avgLoad, currentLoad, cores                              |

## 使用示例

### 获取完整系统概览

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/computer/basicsInfo \
  -H "Content-Type: application/json" \
  -d '{
    "siConfig": {
      "system": "manufacturer,model,version,serial",
      "bios": "vendor,version,releaseDate",
      "baseboard": "manufacturer,model,version",
      "cpu": "manufacturer,brand,speed,cores,physicalCores",
      "mem": "total,free,used",
      "memLayout": "manufacturer,size,type,clockSpeed",
      "graphics": "controllers",
      "battery": "hasBattery,percent,isCharging,maxCapacity",
      "osInfo": "platform,distro,release,arch,hostname"
    }
  }'
```

### 仅查询CPU和内存

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/computer/basicsInfo \
  -H "Content-Type: application/json" \
  -d '{
    "siConfig": {
      "cpu": "brand,speed,cores",
      "mem": "total,free,used"
    }
  }'
```

### 查询网络和磁盘信息

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/computer/basicsInfo \
  -H "Content-Type: application/json" \
  -d '{
    "siConfig": {
      "networkInterfaces": "iface,type,ip4,mac,speed",
      "diskLayout": "type,name,size,vendor",
      "fsSize": "fs,size,used,available,mount"
    }
  }'
```

## 注意事项

- 字段值使用逗号分隔，如 `"cpu": "brand,speed,cores"`
- 传 `*` 或空字符串可获取该类别的全部字段
- 静态硬件信息（如CPU型号、内存条信息）变化频率低，无需频繁查询
- 动态信息（如CPU频率、内存使用率、网络统计）每次查询返回实时数据
