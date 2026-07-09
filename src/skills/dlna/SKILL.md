---
name: dlna
description: |
  DLNA 媒体投屏服务，支持发现局域网中的 DLNA 设备、媒体投屏、播放控制、音量调节、播放列表管理等功能。
  当用户想要将视频或音频投屏到电视、音响等 DLNA 设备时使用此技能。
---

# DLNA 媒体投屏

通过本地 publicRouter API 实现 DLNA 媒体投屏功能。

## 何时使用

- 用户想要将视频/音频投屏到电视
- 用户想要发现局域网中的 DLNA 设备
- 用户想要控制投屏设备的播放（播放/暂停/停止/快进/快退）
- 用户想要调节投屏设备的音量
- 用户想要管理播放列表（下一曲/上一曲）

## API 端点

基础地址：`http://127.0.0.1:14520/public-api`

---

## 接口详情

### 1. 发现 DLNA 设备

使用 SSDP 协议发现局域网中的 DLNA 设备，耗时约 20 秒。

```
POST /public/dlna/discover/devices
```

**请求参数**：无

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `name` | `string` | 设备友好名称 |
| `location` | `string` | 设备描述文档 URL（后续操作的设备标识） |
| `ip` | `string` | 设备 IP 地址 |
| `port` | `number` | 设备端口 |
| `controlURL` | `string` | AVTransport 服务控制 URL |
| `supportsVolume` | `boolean` | 是否支持音量控制 |
| `supportsPlaylist` | `boolean` | 是否支持播放列表 |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/discover/devices \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 2. 获取已发现的设备列表

获取已发现的 DLNA 设备列表（无需重新扫描）。

```
POST /public/dlna/get/devices
```

**请求参数**：无

**响应字段**：同"发现 DLNA 设备"

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/get/devices \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 3. 获取服务端 IP

获取本机在局域网中的 IP 地址，用于构建媒体 URL。

```
POST /public/dlna/get/serverIP
```

**请求参数**：无

**响应**：`string`（IP 地址）

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/get/serverIP \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 4. 媒体投屏

将媒体（视频/音频）投屏到指定 DLNA 设备。

```
POST /public/dlna/cast/media
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |
| `mediaUrl` | `string` | ❌ | 媒体文件的 URL 地址（与 mediaPath 二选一） |
| `mediaPath` | `string` | ❌ | 本地媒体文件路径（与 mediaUrl 二选一） |
| `mediaTitle` | `string` | ❌ | 媒体标题，默认为 'Media' |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `success` | `boolean` | 是否成功 |
| `message` | `string` | 结果消息 |

**示例**：

```bash
# 使用 URL 投屏
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/cast/media \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "mediaUrl": "http://example.com/video.mp4",
    "mediaTitle": "我的视频"
  }'

# 使用本地文件路径投屏
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/cast/media \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "mediaPath": "D:/Videos/movie.mp4",
    "mediaTitle": "本地电影"
  }'
```

---

### 5. 播放控制

控制 DLNA 设备的播放状态。

```
POST /public/dlna/control/playback
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |
| `action` | `string` | ✅ | 控制动作：`play`/`pause`/`stop`/`seek_forward`/`seek_backward` |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `success` | `boolean` | 是否成功 |
| `message` | `string` | 结果消息 |

**示例**：

```bash
# 暂停播放
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/control/playback \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "action": "pause"
  }'

# 继续播放
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/control/playback \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "action": "play"
  }'

# 停止播放
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/control/playback \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "action": "stop"
  }'
```

---

### 6. 获取播放状态

获取 DLNA 设备当前的播放状态信息。

```
POST /public/dlna/get/playback/status
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `transportInfo` | `object` | 传输状态信息 |
| `transportInfo.CurrentTransportState` | `string` | 当前状态：`PLAYING`/`PAUSED_PLAYBACK`/`STOPPED` |
| `transportInfo.CurrentTransportStatus` | `string` | 当前传输状态 |
| `positionInfo` | `object` | 位置信息 |
| `positionInfo.Track` | `string` | 当前轨道号 |
| `positionInfo.TrackDuration` | `string` | 总时长（格式：`HH:MM:SS`） |
| `positionInfo.RelTime` | `string` | 当前播放时间（格式：`HH:MM:SS`） |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/get/playback/status \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml"
  }'
```

---

### 7. 设置音量

设置 DLNA 设备的音量。

```
POST /public/dlna/set/volume
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |
| `volume` | `number` | ✅ | 目标音量（0-100） |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `success` | `boolean` | 是否成功 |
| `message` | `string` | 结果消息 |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/set/volume \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "volume": 50
  }'
```

---

### 8. 获取音量

获取 DLNA 设备当前的音量。

```
POST /public/dlna/get/volume
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |

**响应**：`number`（音量值 0-100）

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/get/volume \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml"
  }'
```

---

### 9. 调整音量

按步长调整 DLNA 设备的音量。

```
POST /public/dlna/adjust/volume
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |
| `direction` | `string` | ✅ | 调整方向：`up`（增加）/`down`（减少） |
| `step` | `number` | ❌ | 步长，默认 10 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `success` | `boolean` | 是否成功 |
| `message` | `string` | 结果消息 |

**示例**：

```bash
# 音量增加 10
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/adjust/volume \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "direction": "up"
  }'

# 音量减少 20
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/adjust/volume \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "direction": "down",
    "step": 20
  }'
```

---

### 10. 播放列表投屏

将播放列表投屏到 DLNA 设备，支持自动切换下一曲。

```
POST /public/dlna/cast/playlist
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |
| `items` | `array` | ✅ | 播放列表项数组 |
| `items[].mediaUrl` | `string` | ❌ | 媒体 URL（与 mediaPath 二选一） |
| `items[].mediaPath` | `string` | ❌ | 本地媒体文件路径（与 mediaUrl 二选一） |
| `items[].mediaTitle` | `string` | ❌ | 媒体标题 |
| `mode` | `string` | ❌ | 播放模式：`normal`（顺序）/`loop`（循环）/`shuffle`（随机），默认 `normal` |
| `autoAdvance` | `boolean` | ❌ | 是否自动切换下一曲，默认 `true` |
| `pollIntervalMs` | `number` | ❌ | 轮询间隔（毫秒），默认 3000 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `success` | `boolean` | 是否成功 |
| `message` | `string` | 结果消息 |
| `currentIndex` | `number` | 当前播放索引 |
| `total` | `number` | 播放列表总数 |
| `mode` | `string` | 播放模式 |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/cast/playlist \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "items": [
      { "mediaPath": "D:/Music/song1.mp3", "mediaTitle": "歌曲1" },
      { "mediaPath": "D:/Music/song2.mp3", "mediaTitle": "歌曲2" },
      { "mediaPath": "D:/Music/song3.mp3", "mediaTitle": "歌曲3" }
    ],
    "mode": "loop",
    "autoAdvance": true
  }'
```

---

### 11. 下一曲

切换到播放列表的下一曲。

```
POST /public/dlna/playlist/next
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `success` | `boolean` | 是否成功 |
| `message` | `string` | 结果消息 |
| `currentIndex` | `number` | 当前播放索引 |
| `total` | `number` | 播放列表总数 |
| `item` | `object?` | 当前播放项（成功时返回） |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/playlist/next \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml"
  }'
```

---

### 12. 上一曲

切换到播放列表的上一曲。

```
POST /public/dlna/playlist/prev
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `deviceLocation` | `string` | ✅ | 目标设备的 location URL |

**响应字段**：同"下一曲"

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/playlist/prev \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml"
  }'
```

---

### 13. 解析媒体 URL

将本地文件路径或壁纸库 ID 解析为可访问的 HTTP URL。

```
POST /public/dlna/resolve/mediaUrls
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `videoIds` | `number[]` | ❌ | 壁纸库视频 ID 数组 |
| `paths` | `string[]` | ❌ | 本地文件路径数组 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `items` | `array` | 解析后的媒体项数组 |
| `items[].mediaUrl` | `string` | 可访问的 HTTP URL |
| `items[].mediaTitle` | `string?` | 媒体标题 |

**示例**：

```bash
# 通过本地路径解析
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/resolve/mediaUrls \
  -H "Content-Type: application/json" \
  -d '{
    "paths": ["D:/Videos/movie1.mp4", "D:/Videos/movie2.mp4"]
  }'

# 通过壁纸库 ID 解析
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/resolve/mediaUrls \
  -H "Content-Type: application/json" \
  -d '{
    "videoIds": [1, 2, 3]
  }'
```

---

## 典型使用流程

### 投屏单个视频

```bash
# 1. 发现设备（约 20 秒）
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/discover/devices \
  -H "Content-Type: application/json" -d '{}'

# 2. 选择设备并投屏
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/cast/media \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "mediaPath": "D:/Videos/movie.mp4"
  }'

# 3. 控制播放
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/control/playback \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "action": "pause"
  }'
```

### 投屏播放列表

```bash
# 1. 发现设备
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/discover/devices \
  -H "Content-Type: application/json" -d '{}'

# 2. 投屏播放列表
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/cast/playlist \
  -H "Content-Type: application/json" \
  -d '{
    "deviceLocation": "http://192.168.1.100:49152/description.xml",
    "items": [
      { "mediaPath": "D:/Music/song1.mp3" },
      { "mediaPath": "D:/Music/song2.mp3" }
    ],
    "mode": "loop"
  }'

# 3. 切换曲目
curl -X POST http://127.0.0.1:14520/public-api/public/dlna/playlist/next \
  -H "Content-Type: application/json" \
  -d '{ "deviceLocation": "http://192.168.1.100:49152/description.xml" }'
```

---

## 注意事项

- 发现设备操作使用 SSDP 协议，耗时约 20 秒
- `deviceLocation` 是设备的唯一标识，从发现设备接口获取
- 使用 `mediaPath` 投屏本地文件时，系统会自动创建临时 HTTP 服务
- 音量控制需要设备支持（`supportsVolume` 为 `true`）
- 播放列表功能需要设备支持或开启 `autoAdvance` 模式
- 快进/快退操作每次调整 10 秒
