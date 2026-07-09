---
name: desktop-wallpaper
description: |
  管理和切换桌面壁纸，包括查询壁纸库、新增壁纸、切换壁纸、
  控制播放状态、调整音量等。支持多显示器独立控制。
  当用户想要更换壁纸、查询壁纸、控制壁纸播放时使用此技能。
---

# 桌面壁纸管理

通过本地 publicRouter API 管理和切换桌面壁纸。

## 何时使用

- 用户想要更换桌面壁纸
- 用户想查询壁纸库中的壁纸
- 用户想新增壁纸到壁纸库
- 用户想控制壁纸播放（播放/暂停/上一个/下一个）
- 用户想调整壁纸音量
- 用户想开启或关闭壁纸功能
- 用户想在指定显示器上设置不同壁纸
- 用户想查看当前壁纸开启状态
- 用户想查看显示器信息

## API 端点

基础地址：`http://127.0.0.1:14520/public-api`

## 壁纸标签枚举

新增壁纸时，`tags` 字段从以下枚举中选择，可多选：

| 枚举值 | 说明 |
|--------|------|
| `nature` | 自然风景 |
| `anime` | 动漫 |
| `game` | 游戏 |
| `movie` | 影视 |
| `animal` | 动物 |
| `city` | 城市 |
| `abstract` | 抽象 |
| `science` | 科技 |
| `music` | 音乐 |
| `holiday` | 节日 |
| `sport` | 运动 |
| `other` | 其他 |

## 壁纸类型枚举

| 枚举值 | 说明 |
|--------|------|
| `video` | 视频壁纸 |
| `image` | 图片壁纸 |

## 壁纸来源枚举

| 枚举值 | 说明 |
|--------|------|
| `local` | 本地壁纸 |
| `serve` | 云服务壁纸 |

## 图片动效类型枚举

| 枚举值 | 说明 |
|--------|------|
| `static` | 静态壁纸 |
| `music` | 音乐可视化壁纸 |

## 音频可视化类型枚举

| 枚举值 | 说明 |
|--------|------|
| `desktop` | 桌面音频可视化 |
| `assignMusic` | 指定音乐可视化 |
| `onlyMusic` | 仅播放音乐 |

## 播放模式枚举

| 枚举值 | 说明 |
|--------|------|
| `singleCycle` | 单个循环 |
| `cycle` | 循环播放 |
| `random` | 随机播放 |
| `sortOrder` | 顺序播放 |

---

## 接口详情

### 1. 检查壁纸开启状态

查询当前壁纸功能是否已开启，以及当前播放信息。

```
POST /public/desktop/wallpaper/status
```

**请求参数**：无

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `isOpen` | `boolean` | 是否已开启壁纸 |
| `currentPlayId` | `number?` | 当前播放的壁纸ID |
| `currentPlayPath` | `string?` | 当前播放的壁纸路径 |
| `displayCount` | `number` | 当前显示器数量 |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/status \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 2. 获取显示器信息

获取所有显示器的详细信息，包括每个显示器当前播放的壁纸和音量。

```
POST /public/desktop/wallpaper/displays
```

**请求参数**：无

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `displays` | `array` | 显示器列表 |
| `displays[].wallpaperWindowId` | `string` | 壁纸窗口通信ID（用于指定显示器操作） |
| `displays[].displayId` | `number` | 显示器索引 |
| `displays[].displayLabel` | `string` | 显示器标签（如"主显示器"、"显示器 2"） |
| `displays[].bounds` | `object` | 显示器边界信息（x, y, width, height） |
| `displays[].scaleFactor` | `number` | 缩放因子 |
| `displays[].isPrimary` | `boolean` | 是否主显示器 |
| `displays[].currentPlayId` | `number?` | 该显示器当前播放的壁纸ID |
| `displays[].currentPlayPath` | `string?` | 该显示器当前播放的壁纸路径 |
| `displays[].volume` | `number?` | 该显示器当前音量 |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/displays \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 3. 新增壁纸

向壁纸库中添加一个新的壁纸。

```
POST /public/desktop/wallpaper/add
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | `string` | ✅ | 壁纸名称，如"星空夜景" |
| `wallpaperType` | `string` | ✅ | 壁纸媒体类型，枚举值：`video`（视频壁纸）/ `image`（图片壁纸） |
| `type` | `string` | ❌ | 壁纸来源类型，枚举值：`local`（本地）/ `serve`（云服务），默认 `local` |
| `videoPath` | `string` | ❌ | 视频壁纸文件路径，`wallpaperType` 为 `video` 时必填 |
| `videoPreviewPath` | `string` | ❌ | 视频/图片封面预览图路径 |
| `imagePath` | `string` | ❌ | 图片壁纸文件路径，`wallpaperType` 为 `image` 时必填 |
| `tags` | `string[]` | ❌ | 壁纸标签，从标签枚举中选择，如 `["nature", "anime"]` |
| `remark` | `string` | ❌ | 壁纸备注说明 |
| `animateType` | `string` | ❌ | 图片壁纸动效类型，枚举值：`static`/`music`，仅 `wallpaperType` 为 `image` 时有效 |
| `imageAnimateType` | `string` | ❌ | 图片选择对应动效，仅 `wallpaperType` 为 `image` 时有效 |
| `imageAudioType` | `string` | ❌ | 音频可视化类型，枚举值：`desktop`/`assignMusic`/`onlyMusic`，仅 `animateType` 为 `music` 时有效 |
| `imageAudioPath` | `string` | ❌ | 音频可视化指定音乐地址，仅 `imageAudioType` 为 `assignMusic` 时必填 |

**示例**：

```bash
# 新增视频壁纸
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/add \
  -H "Content-Type: application/json" \
  -d '{
    "name": "星空夜景",
    "wallpaperType": "video",
    "type": "local",
    "videoPath": "C:/Videos/starry_night.mp4",
    "videoPreviewPath": "C:/Videos/starry_night_preview.jpg",
    "tags": ["nature", "science"],
    "remark": "美丽的星空夜景视频壁纸"
  }'

# 新增图片壁纸（带音乐可视化）
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/add \
  -H "Content-Type: application/json" \
  -d '{
    "name": "赛博朋克城市",
    "wallpaperType": "image",
    "type": "local",
    "imagePath": "C:/Images/cyber_city.png",
    "animateType": "music",
    "imageAudioType": "desktop",
    "tags": ["city", "science"],
    "remark": "赛博朋克风格城市壁纸"
  }'
```

---

### 4. 查询壁纸列表

分页查询壁纸库中的壁纸列表。

```
POST /public/desktop/wallpaper/query
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | `string` | ❌ | 壁纸名称模糊搜索 |
| `type` | `string` | ❌ | 壁纸来源类型筛选 |
| `wallpaperType` | `string` | ❌ | 壁纸媒体类型筛选 `video`/`image` |
| `tags` | `string` | ❌ | 壁纸标签筛选 |
| `page` | `number` | ❌ | 页码，默认1 |
| `pageSize` | `number` | ❌ | 每页数量，默认10 |

**示例**：

```bash
# 查询所有壁纸
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/query \
  -H "Content-Type: application/json" \
  -d '{}'

# 按名称搜索
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/query \
  -H "Content-Type: application/json" \
  -d '{
    "name": "星空"
  }'

# 按类型筛选视频壁纸
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/query \
  -H "Content-Type: application/json" \
  -d '{
    "wallpaperType": "video"
  }'
```

---

### 5. 获取壁纸详情

根据ID获取单个壁纸的详细信息。

```
POST /public/desktop/wallpaper/detail
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `number` | ✅ | 壁纸ID |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/detail \
  -H "Content-Type: application/json" \
  -d '{
    "id": 1
  }'
```

---

### 6. 播放/切换壁纸

播放指定壁纸。默认切换所有显示器，可通过 `wallpaperWindowId` 指定单个显示器切换。

```
POST /public/desktop/wallpaper/play
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `videoId` | `number` | ✅ | 要播放的壁纸ID |
| `wallpaperWindowId` | `string` | ❌ | 指定显示器窗口ID（不传则切换所有窗口），可通过 `/public/desktop/wallpaper/displays` 获取 |

**示例**：

```bash
# 切换所有显示器的壁纸
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/play \
  -H "Content-Type: application/json" \
  -d '{
    "videoId": 3
  }'

# 仅切换指定显示器的壁纸
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/play \
  -H "Content-Type: application/json" \
  -d '{
    "videoId": 3,
    "wallpaperWindowId": "wallpaper-1"
  }'
```

---

### 7. 下一个壁纸

切换到下一个壁纸。默认切换所有显示器，可指定单个显示器。

```
POST /public/desktop/wallpaper/next
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `wallpaperWindowId` | `string` | ❌ | 指定显示器窗口ID（不传则切换所有窗口） |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/next \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 8. 上一个壁纸

切换到上一个壁纸。默认切换所有显示器，可指定单个显示器。

```
POST /public/desktop/wallpaper/last
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `wallpaperWindowId` | `string` | ❌ | 指定显示器窗口ID（不传则切换所有窗口） |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/last \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 9. 开启/关闭壁纸

切换壁纸功能的开启和关闭状态。

```
POST /public/desktop/wallpaper/openOrClose
```

**请求参数**：无

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/openOrClose \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 10. 查询播放控制器

获取当前壁纸播放控制器的完整配置信息。

```
POST /public/desktop/wallpaper/control/query
```

**请求参数**：无

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `playPattern` | `string` | 播放循环模式 |
| `playVolume` | `number` | 默认全局音量 |
| `playStatus` | `string` | 播放/暂停状态 |
| `quickLock` | `boolean` | 是否锁定控制面板 |
| `playId` | `number?` | 当前播放视频ID |
| `playVideoPath` | `string?` | 当前播放视频地址 |
| `wallpaperAssignPlay` | `object?` | 不同显示器单独播放缓存 |
| `wallpaperIds` | `string[]?` | 壁纸窗口通信ID列表 |
| `wallpaperVolumes` | `object?` | 各显示器独立音量 |
| `wallpaperPlayerListPattern` | `string/number` | 合辑指定模式 |

**示例**：

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/control/query \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 11. 调整音量

调整壁纸播放音量。默认调整全局音量，可通过 `wallpaperWindowId` 指定单个显示器音量。

```
POST /public/desktop/wallpaper/volume
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `volume` | `number` | ✅ | 音量值，范围 0-100 |
| `wallpaperWindowId` | `string` | ❌ | 指定显示器窗口ID（不传则调整全局音量） |

**示例**：

```bash
# 调整全局音量
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/volume \
  -H "Content-Type: application/json" \
  -d '{
    "volume": 50
  }'

# 调整指定显示器音量
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/volume \
  -H "Content-Type: application/json" \
  -d '{
    "volume": 30,
    "wallpaperWindowId": "wallpaper-1"
  }'
```

---

### 12. 切换播放模式

切换壁纸的播放列表模式（全部壁纸或指定合辑）。

```
POST /public/desktop/wallpaper/playPattern
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `wallpaperPlayerListPattern` | `string/number` | ✅ | 播放列表模式，`initPlayer` 表示全部壁纸，数字表示合辑ID |
| `playId` | `number` | ❌ | 可选，指定播放的壁纸ID |

**示例**：

```bash
# 切换到全部壁纸模式
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playPattern \
  -H "Content-Type: application/json" \
  -d '{
    "wallpaperPlayerListPattern": "initPlayer"
  }'

# 切换到指定合辑
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playPattern \
  -H "Content-Type: application/json" \
  -d '{
    "wallpaperPlayerListPattern": 2
  }'
```

---

## 注意事项

- 所有接口均为 POST 请求，Content-Type 为 `application/json`
- 壁纸功能需要先通过 `/public/desktop/wallpaper/openOrClose` 开启后，播放控制类接口才能生效
- 指定显示器操作需要先通过 `/public/desktop/wallpaper/displays` 获取 `wallpaperWindowId`
- 新增壁纸时，视频/图片路径需为本地有效文件路径
- `tags` 字段传入字符串数组，系统内部会自动转为逗号拼接存储
