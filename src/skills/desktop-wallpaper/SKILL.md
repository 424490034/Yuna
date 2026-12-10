---
name: desktop-wallpaper
description: |
  管理和切换桌面壁纸，包括查询壁纸库、新增/批量新增/编辑/删除壁纸、切换壁纸、
  控制播放状态、调整音量、管理播放合辑、配置挂载参数、视频截图等。支持多显示器独立控制。
  当用户想要更换壁纸、查询或维护壁纸库、控制壁纸播放、管理播放合辑、查询显示器时使用此技能。
---

# 桌面壁纸管理

通过本地 publicRouter API 管理和切换桌面壁纸，覆盖壁纸库增删改查、播放控制、播放合辑、挂载配置、视频截图与显示器信息等完整能力。

## 何时使用

- 用户想要更换桌面壁纸
- 用户想查询壁纸库中的壁纸、查看单个壁纸详情
- 用户想新增、批量新增、编辑或删除壁纸
- 用户想控制壁纸播放（播放/暂停/上一个/下一个/快退/快进）
- 用户想调整壁纸音量、切换播放模式
- 用户想开启或关闭壁纸功能
- 用户想在指定显示器上设置不同壁纸
- 用户想管理播放合辑（新增/编辑/删除/查询/绑定/解绑壁纸）
- 用户想查看或修改壁纸挂载配置、诊断壁纸层、重建壁纸窗口
- 用户想获取视频封面截图
- 用户想查看当前壁纸开启状态、显示器信息、壁纸窗口信息

## API 端点

基础地址：`http://127.0.0.1:14520/public-api`

所有接口均为 `POST` 请求，`Content-Type` 为 `application/json`。

## 接口总览

| 分类 | 接口 | 路径 |
|------|------|------|
| 状态 | 检查壁纸开启状态 | `/public/desktop/wallpaper/status` |
| 状态 | 获取显示器信息 | `/public/desktop/wallpaper/displays` |
| 状态 | 查询壁纸窗口列表 | `/public/desktop/wallpaper/windows/query` |
| 壁纸库 | 新增壁纸 | `/public/desktop/wallpaper/add` |
| 壁纸库 | 批量新增壁纸 | `/public/desktop/wallpaper/batch/add` |
| 壁纸库 | 编辑壁纸 | `/public/desktop/wallpaper/edit` |
| 壁纸库 | 删除壁纸 | `/public/desktop/wallpaper/del` |
| 壁纸库 | 查询壁纸列表 | `/public/desktop/wallpaper/query` |
| 壁纸库 | 获取壁纸详情 | `/public/desktop/wallpaper/detail` |
| 播放控制 | 播放/切换壁纸 | `/public/desktop/wallpaper/play` |
| 播放控制 | 下一个壁纸 | `/public/desktop/wallpaper/next` |
| 播放控制 | 上一个壁纸 | `/public/desktop/wallpaper/last` |
| 播放控制 | 快退/快进视频 | `/public/desktop/wallpaper/backOrForward` |
| 播放控制 | 指定显示器播放 | `/public/desktop/wallpaper/assign/play` |
| 播放控制 | 开启/关闭壁纸 | `/public/desktop/wallpaper/openOrClose` |
| 播放控制 | 查询播放控制器 | `/public/desktop/wallpaper/control/query` |
| 播放控制 | 编辑播放控制器 | `/public/desktop/wallpaper/control/edit` |
| 播放控制 | 调整音量 | `/public/desktop/wallpaper/volume` |
| 播放控制 | 切换播放模式 | `/public/desktop/wallpaper/playPattern` |
| 播放合辑 | 新增合辑 | `/public/desktop/wallpaper/playList/add` |
| 播放合辑 | 编辑合辑 | `/public/desktop/wallpaper/playList/edit` |
| 播放合辑 | 删除合辑 | `/public/desktop/wallpaper/playList/del` |
| 播放合辑 | 查询合辑 | `/public/desktop/wallpaper/playList/query` |
| 播放合辑 | 绑定壁纸到合辑 | `/public/desktop/wallpaper/playList/bind` |
| 播放合辑 | 从合辑解绑壁纸 | `/public/desktop/wallpaper/playList/delBind` |
| 挂载配置 | 查询挂载配置 | `/public/desktop/wallpaper/attachConfig/query` |
| 挂载配置 | 编辑挂载配置 | `/public/desktop/wallpaper/attachConfig/edit` |
| 挂载配置 | 壁纸层诊断 | `/public/desktop/wallpaper/attachConfig/diagnostic` |
| 挂载配置 | 重建壁纸窗口 | `/public/desktop/wallpaper/attachConfig/rebuildWindow` |
| 挂载配置 | 查询 Windows 版本 | `/public/desktop/wallpaper/attachConfig/windowsVersion` |
| 截图 | 视频截图 | `/public/desktop/wallpaper/screenshot` |
| 截图 | 批量视频截图 | `/public/desktop/wallpaper/screenshot/batch` |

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

## 播放状态枚举

| 枚举值 | 说明 |
|--------|------|
| `play` | 播放 |
| `pause` | 暂停 |

## 挂载配置枚举

| 字段 | 取值 | 说明 |
|------|------|------|
| `wallpaperPattern` | `pure` / `macos` | 壁纸层模式：纯壁纸 / MacOS 风格 |
| `performanceMode` | `normal` / `extreme` / `powerSaving` | 性能模式 |
| `taskbarAccentState` | 数字枚举 | 任务栏透明状态 |

---

## 状态与显示器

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
| `displays[].displayId` | `number` | 显示器索引（从0开始） |
| `displays[].displayLabel` | `string` | 显示器标签（如"主显示器"、"显示器 2"） |
| `displays[].bounds` | `object` | 显示器边界信息（x, y, width, height） |
| `displays[].scaleFactor` | `number` | 缩放因子 |
| `displays[].isPrimary` | `boolean` | 是否主显示器 |
| `displays[].currentPlayId` | `number?` | 该显示器当前播放的壁纸ID |
| `displays[].currentPlayPath` | `string?` | 该显示器当前播放的壁纸路径 |
| `displays[].volume` | `number?` | 该显示器当前音量 |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/displays \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 3. 查询壁纸窗口列表

查询每个显示器对应的壁纸窗口信息（用于重建窗口、快捷配置等场景）。

```
POST /public/desktop/wallpaper/windows/query
```

**请求参数**：无

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `windows` | `array` | 壁纸窗口列表 |
| `windows[].wallpaperWindowId` | `string` | 壁纸窗口通信ID |
| `windows[].index` | `number` | 窗口序号（从1开始） |
| `windows[].resolution` | `string` | 窗口分辨率（如 `1920x1080`） |
| `windows[].wallpaperName` | `string` | 当前展示的壁纸名称（无壁纸时为 `-`） |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/windows/query \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

## 壁纸库管理

### 4. 新增壁纸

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

**响应**：字符串 `success`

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

### 5. 批量新增壁纸

一次写入多个壁纸，可选同时创建一个播放合辑并绑定这些壁纸。

```
POST /public/desktop/wallpaper/batch/add
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | `string` | ✅ | 壁纸名称（本批共享） |
| `type` | `string` | ❌ | 壁纸来源类型，默认 `local` |
| `remark` | `string` | ❌ | 壁纸备注（本批共享） |
| `tags` | `string` | ❌ | 壁纸标签，逗号拼接字符串 |
| `createWallpaperPlayList` | `boolean` | ✅ | 是否同时创建播放合辑 |
| `wallpaperPlayListName` | `string` | ❌ | 待创建合辑名称，`createWallpaperPlayList` 为 `true` 时必填 |
| `wallpaperData` | `array` | ✅ | 壁纸项数组 |
| `wallpaperData[].wallpaperPath` | `string` | ✅ | 壁纸文件路径 |
| `wallpaperData[].wallpaperPreviewPath` | `string` | ✅ | 壁纸预览图路径 |
| `wallpaperData[].wallpaperType` | `string` | ❌ | `video` / `image`，默认 `image` |
| `wallpaperData[].animateType` | `string` | ❌ | 图片动效类型 |
| `wallpaperData[].imageAnimateType` | `string` | ❌ | 图片选择对应动效 |
| `wallpaperData[].imageAudioType` | `string` | ❌ | 音频可视化类型 |
| `wallpaperData[].imageAudioPath` | `string` | ❌ | 音频可视化指定音乐地址 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `added` | `number` | 成功新增数量 |
| `failed` | `array` | 失败明细 |
| `failed[].path` | `string` | 失败项路径 |
| `failed[].reason` | `string` | 失败原因 |
| `playlistCreated` | `boolean` | 是否创建了合辑 |
| `playlistId` | `number?` | 合辑 ID |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/batch/add \
  -H "Content-Type: application/json" \
  -d '{
    "name": "旅行风景",
    "type": "local",
    "tags": "nature,travel",
    "createWallpaperPlayList": true,
    "wallpaperPlayListName": "旅行合辑",
    "wallpaperData": [
      { "wallpaperPath": "C:/Videos/a.mp4", "wallpaperPreviewPath": "C:/Videos/a.jpg", "wallpaperType": "video" },
      { "wallpaperPath": "C:/Images/b.png", "wallpaperPreviewPath": "C:/Images/b.png", "wallpaperType": "image" }
    ]
  }'
```

---

### 6. 编辑壁纸

编辑已有壁纸信息。

```
POST /public/desktop/wallpaper/edit
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `number` | ✅ | 壁纸ID |
| `name` | `string` | ❌ | 壁纸名称 |
| `type` | `string` | ❌ | 壁纸来源类型 |
| `wallpaperType` | `string` | ❌ | 壁纸媒体类型 |
| `tags` | `string[]` | ❌ | 壁纸标签数组 |
| `remark` | `string` | ❌ | 壁纸备注 |
| `videoPath` | `string` | ❌ | 视频壁纸文件路径 |
| `videoPreviewPath` | `string` | ❌ | 视频封面路径 |
| `imagePath` | `string` | ❌ | 图片壁纸文件路径 |
| `animateType` | `string` | ❌ | 图片动效类型 |
| `imageAnimateType` | `string` | ❌ | 图片选择对应动效 |
| `imageAudioType` | `string` | ❌ | 音频可视化类型 |
| `imageAudioPath` | `string` | ❌ | 音频可视化指定音乐地址 |

> 注意：未传的字段不会被覆盖，但 `tags` 缺失会被清空为空标签，编辑时请按需一并传入 `tags`。

**响应**：字符串 `success`

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/edit \
  -H "Content-Type: application/json" \
  -d '{
    "id": 3,
    "name": "星空夜景（新）",
    "tags": ["nature", "night"]
  }'
```

---

### 7. 删除壁纸

删除指定壁纸，同时会清理其在播放合辑中的绑定关系。

```
POST /public/desktop/wallpaper/del
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `number` | ✅ | 壁纸ID |

**响应**：字符串 `success`

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/del \
  -H "Content-Type: application/json" \
  -d '{ "id": 3 }'
```

---

### 8. 查询壁纸列表

分页查询壁纸库中的壁纸列表。

```
POST /public/desktop/wallpaper/query
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | `string` | ❌ | 壁纸名称模糊搜索 |
| `type` | `string` | ❌ | 壁纸来源类型筛选 |
| `page` | `number` | ❌ | 页码，默认1 |
| `pageSize` | `number` | ❌ | 每页数量，默认10 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `page` | `number` | 当前页码 |
| `pageSize` | `number` | 每页数量 |
| `total` | `number` | 总数 |
| `list` | `array` | 壁纸列表（字段同壁纸模型） |

```bash
# 查询所有壁纸
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/query \
  -H "Content-Type: application/json" \
  -d '{}'

# 按名称搜索
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/query \
  -H "Content-Type: application/json" \
  -d '{ "name": "星空", "page": 1, "pageSize": 30 }'
```

---

### 9. 获取壁纸详情

根据ID获取单个壁纸的详细信息。

```
POST /public/desktop/wallpaper/detail
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `number` | ✅ | 壁纸ID |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/detail \
  -H "Content-Type: application/json" \
  -d '{ "id": 1 }'
```

---

## 播放控制

### 10. 播放/切换壁纸

播放指定壁纸。默认切换所有显示器，可通过 `wallpaperWindowId` 指定单个显示器切换。

```
POST /public/desktop/wallpaper/play
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `videoId` | `number` | ✅ | 要播放的壁纸ID |
| `wallpaperWindowId` | `string` | ❌ | 指定显示器窗口ID（不传则切换所有窗口） |

```bash
# 切换所有显示器
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/play \
  -H "Content-Type: application/json" \
  -d '{ "videoId": 3 }'

# 仅切换指定显示器
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/play \
  -H "Content-Type: application/json" \
  -d '{ "videoId": 3, "wallpaperWindowId": "wallpaper-1" }'
```

---

### 11. 下一个壁纸

切换到下一个壁纸。默认切换所有显示器，可指定单个显示器。

```
POST /public/desktop/wallpaper/next
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `wallpaperWindowId` | `string` | ❌ | 指定显示器窗口ID（不传则切换所有窗口） |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/next \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 12. 上一个壁纸

切换到上一个壁纸。默认切换所有显示器，可指定单个显示器。

```
POST /public/desktop/wallpaper/last
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `wallpaperWindowId` | `string` | ❌ | 指定显示器窗口ID（不传则切换所有窗口） |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/last \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 13. 快退/快进视频

对当前播放的视频壁纸执行快退/快进（上一个/下一个）。

```
POST /public/desktop/wallpaper/backOrForward
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `type` | `string` | ✅ | `next`（快进/下一个）或 `back`（快退/上一个） |

**响应**：字符串 `success`，或 `{ "status": "info", "message": "..." }`（壁纸未开启等前置条件不满足）

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/backOrForward \
  -H "Content-Type: application/json" \
  -d '{ "type": "next" }'
```

---

### 14. 指定显示器播放

在指定显示器上播放壁纸，并设定播放合辑模式（需要壁纸功能已开启）。

```
POST /public/desktop/wallpaper/assign/play
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `wallpaperWindowId` | `string` | ✅ | 目标显示器窗口ID |
| `videoId` | `number` | ✅ | 要播放的壁纸ID |
| `wallpaperPlayerListPattern` | `string/number` | ❌ | `initPlayer`（全部壁纸）或合辑ID，默认 `initPlayer` |

**响应**：字符串 `success`

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/assign/play \
  -H "Content-Type: application/json" \
  -d '{ "wallpaperWindowId": "wallpaper-1", "videoId": 3, "wallpaperPlayerListPattern": "initPlayer" }'
```

---

### 15. 开启/关闭壁纸

切换壁纸功能的开启和关闭状态。

```
POST /public/desktop/wallpaper/openOrClose
```

**请求参数**：无

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/openOrClose \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 16. 查询播放控制器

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

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/control/query \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 17. 编辑播放控制器

部分更新播放控制器配置，返回更新后的完整控制器。

```
POST /public/desktop/wallpaper/control/edit
```

**请求参数**（均为可选，按需传入）：

| 字段 | 类型 | 说明 |
|------|------|------|
| `playPattern` | `string` | 播放循环模式 |
| `playVolume` | `number` | 全局音量 |
| `playStatus` | `string` | `play`（播放）/ `pause`（暂停） |
| `quickLock` | `boolean` | 是否锁定控制面板 |
| `playId` | `number` | 当前播放视频ID |
| `playVideoPath` | `string` | 当前播放视频地址 |
| `wallpaperAssignPlay` | `object` | 不同显示器单独播放缓存 |
| `wallpaperVolumes` | `object` | 各显示器独立音量 |
| `wallpaperPlayerListPattern` | `string/number` | 合辑指定模式 |

**响应**：更新后的播放控制器配置

```bash
# 暂停播放
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/control/edit \
  -H "Content-Type: application/json" \
  -d '{ "playStatus": "pause" }'
```

---

### 18. 调整音量

调整壁纸播放音量。默认调整全局音量，可通过 `wallpaperWindowId` 指定单个显示器音量。

```
POST /public/desktop/wallpaper/volume
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `volume` | `number` | ✅ | 音量值，范围 0-100 |
| `wallpaperWindowId` | `string` | ❌ | 指定显示器窗口ID（不传则调整全局音量） |

```bash
# 调整全局音量
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/volume \
  -H "Content-Type: application/json" \
  -d '{ "volume": 50 }'

# 调整指定显示器音量
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/volume \
  -H "Content-Type: application/json" \
  -d '{ "volume": 30, "wallpaperWindowId": "wallpaper-1" }'
```

---

### 19. 切换播放模式

切换壁纸的播放列表模式（全部壁纸或指定合辑）。

```
POST /public/desktop/wallpaper/playPattern
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `wallpaperPlayerListPattern` | `string/number` | ✅ | `initPlayer` 表示全部壁纸，数字表示合辑ID |
| `playId` | `number` | ❌ | 可选，指定播放的壁纸ID |

```bash
# 切换到全部壁纸模式
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playPattern \
  -H "Content-Type: application/json" \
  -d '{ "wallpaperPlayerListPattern": "initPlayer" }'

# 切换到指定合辑
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playPattern \
  -H "Content-Type: application/json" \
  -d '{ "wallpaperPlayerListPattern": 2 }'
```

---

## 播放合辑

### 20. 新增合辑

创建一个播放合辑。

```
POST /public/desktop/wallpaper/playList/add
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | `string` | ✅ | 合辑名称 |
| `sort` | `number` | ❌ | 排序值 |

**响应**：字符串 `success`

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playList/add \
  -H "Content-Type: application/json" \
  -d '{ "name": "旅行合辑" }'
```

---

### 21. 编辑合辑

编辑合辑名称或排序。

```
POST /public/desktop/wallpaper/playList/edit
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `number` | ✅ | 合辑ID |
| `name` | `string` | ❌ | 合辑名称 |
| `sort` | `number` | ❌ | 排序值 |

**响应**：字符串 `success`

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playList/edit \
  -H "Content-Type: application/json" \
  -d '{ "id": 2, "name": "旅行合辑（新）" }'
```

---

### 22. 删除合辑

删除指定播放合辑。

```
POST /public/desktop/wallpaper/playList/del
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `number` | ✅ | 合辑ID |

**响应**：字符串 `success`

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playList/del \
  -H "Content-Type: application/json" \
  -d '{ "id": 2 }'
```

---

### 23. 查询合辑

分页查询播放合辑，返回每个合辑包含的壁纸。

```
POST /public/desktop/wallpaper/playList/query
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | `string` | ❌ | 合辑名称模糊搜索 |
| `page` | `number` | ❌ | 页码，默认1 |
| `pageSize` | `number` | ❌ | 每页数量，默认20 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `page` | `number` | 当前页码 |
| `pageSize` | `number` | 每页数量 |
| `total` | `number` | 合辑总数 |
| `list` | `array` | 合辑列表 |
| `list[].id` | `number` | 合辑ID |
| `list[].name` | `string` | 合辑名称 |
| `list[].sort` | `number` | 排序值 |
| `list[].wallpapers` | `array` | 合辑内壁纸列表 |
| `list[].wallpaperIds` | `number[]` | 合辑内壁纸ID列表 |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playList/query \
  -H "Content-Type: application/json" \
  -d '{ "page": 1, "pageSize": 20 }'
```

---

### 24. 绑定壁纸到合辑

将壁纸加入指定播放合辑。

```
POST /public/desktop/wallpaper/playList/bind
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `listId` | `number` | ✅ | 合辑ID |
| `wallpaperId` | `number` | ✅ | 壁纸ID |

**响应**：字符串 `success`

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playList/bind \
  -H "Content-Type: application/json" \
  -d '{ "listId": 2, "wallpaperId": 3 }'
```

---

### 25. 从合辑解绑壁纸

将壁纸从指定播放合辑移除。

```
POST /public/desktop/wallpaper/playList/delBind
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `listId` | `number` | ✅ | 合辑ID |
| `wallpaperId` | `number` | ✅ | 壁纸ID |

**响应**：字符串 `success`

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/playList/delBind \
  -H "Content-Type: application/json" \
  -d '{ "listId": 2, "wallpaperId": 3 }'
```

---

## 挂载配置

### 26. 查询挂载配置

查询壁纸窗口挂载配置。

```
POST /public/desktop/wallpaper/attachConfig/query
```

**请求参数**：无

**响应字段**（节选）：

| 字段 | 类型 | 说明 |
|------|------|------|
| `aboveIcons` | `boolean` | 壁纸桌面图标是否在上方 |
| `forwardMouseInput` | `boolean` | 是否转发鼠标输入到壁纸层 |
| `forwardKeyboardInput` | `boolean` | 是否转发键盘输入到壁纸层 |
| `mouseFilter` | `boolean` | 是否启用鼠标过滤 |
| `cornerPreference` | `number` | Win11 圆角偏好（0默认/1大/2小/3小大） |
| `windowTransparency` | `number` | 窗口透明度 0-255 |
| `wallpaperPattern` | `string` | `pure` / `macos` |
| `performanceMode` | `string` | `normal` / `extreme` / `powerSaving` |
| `smartPerformance` | `boolean` | 智能性能检测开关 |
| `idlePause` | `boolean` | 空闲暂停开关 |
| `wallpaperVolume` | `number` | 壁纸音量 0-1 |
| `wallpaperMuted` | `boolean` | 壁纸是否静音 |
| `taskbarAccent` | `boolean` | 任务栏透明开关 |
| `taskbarInsetsEnabled` | `boolean` | 是否启用任务栏内边距 |
| `shortcutScopeAll` | `boolean` | 快捷键是否全局生效 |
| `shortcutScopeWindows` | `string[]` | 快捷键生效的壁纸窗口列表 |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/attachConfig/query \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 27. 编辑挂载配置

部分更新挂载配置，返回更新后的完整配置。

```
POST /public/desktop/wallpaper/attachConfig/edit
```

**请求参数**：`Partial<挂载配置>`，字段同「查询挂载配置」的响应字段，按需传入。

**响应**：更新后的完整挂载配置

```bash
# 切换为省电模式
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/attachConfig/edit \
  -H "Content-Type: application/json" \
  -d '{ "performanceMode": "powerSaving" }'
```

---

### 28. 壁纸层诊断

执行壁纸层健康诊断或恢复操作。

```
POST /public/desktop/wallpaper/attachConfig/diagnostic
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `action` | `string` | ✅ | 诊断动作，见下表 |

**action 取值**：

| 取值 | 说明 |
|------|------|
| `healthCheck` | 壁纸层健康检查 |
| `recoveryStats` | 获取恢复统计 |
| `forceRecovery` | 强制恢复 |
| `refreshZOrder` | 刷新窗口层级 |
| `explorerPid` | 获取资源管理器进程ID |
| `fullScreenStatus` | 是否处于全屏应用 |
| `powerStatus` | 获取电源状态 |
| `idleTime` | 获取空闲时间 |
| `activePauseReasons` | 获取当前暂停原因 |
| `volumeStatus` | 获取壁纸进程音量/静音状态 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `action` | `string` | 与请求一致 |
| `data` | `any` | 对应动作的结果数据 |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/attachConfig/diagnostic \
  -H "Content-Type: application/json" \
  -d '{ "action": "healthCheck" }'
```

---

### 29. 重建壁纸窗口

销毁并重新挂载壁纸窗口（壁纸未开启时返回 `success: false`）。

```
POST /public/desktop/wallpaper/attachConfig/rebuildWindow
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `immediate` | `boolean` | ❌ | 是否立即重建 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `success` | `boolean` | 是否成功触发重建 |
| `windowCount` | `number` | 重建的窗口数量 |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/attachConfig/rebuildWindow \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

### 30. 查询 Windows 版本

获取系统 Windows 版本信息。

```
POST /public/desktop/wallpaper/attachConfig/windowsVersion
```

**请求参数**：无

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `major` | `number` | 主版本号 |
| `minor` | `number` | 次版本号 |
| `build` | `number` | 构建号 |
| `isWindows10OrLower` | `boolean` | 是否 Win10 及以下 |
| `isRaisedDesktop` | `boolean` | 是否为 Raised Desktop 架构 |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/attachConfig/windowsVersion \
  -H "Content-Type: application/json" \
  -d '{}'
```

---

## 视频截图

### 31. 视频截图

为指定视频生成封面截图。

```
POST /public/desktop/wallpaper/screenshot
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `videoPath` | `string` | ✅ | 视频文件路径 |

**响应字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `fileName` | `string` | 封面文件名 |
| `filePath` | `string` | 封面文件路径 |

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/screenshot \
  -H "Content-Type: application/json" \
  -d '{ "videoPath": "C:/Videos/starry_night.mp4" }'
```

---

### 32. 批量视频截图

为多个视频批量生成封面截图。

```
POST /public/desktop/wallpaper/screenshot/batch
```

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `videoPaths` | `string[]` | ✅ | 视频文件路径数组 |

**响应**：数组，每项包含 `fileName`、`filePath` 及对应 `videoPath`。

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/desktop/wallpaper/screenshot/batch \
  -H "Content-Type: application/json" \
  -d '{ "videoPaths": ["C:/Videos/a.mp4", "C:/Videos/b.mp4"] }'
```

---

## 注意事项

- 所有接口均为 POST 请求，Content-Type 为 `application/json`
- 壁纸功能需要先通过 `/public/desktop/wallpaper/openOrClose` 开启后，播放控制类接口才能生效
- 指定显示器操作需要先通过 `/public/desktop/wallpaper/displays` 获取 `wallpaperWindowId`
- 新增壁纸时，视频/图片路径需为本地有效文件路径
- 新增接口的 `tags` 传入字符串数组，系统内部会自动转为逗号拼接存储；批量新增接口的 `tags` 直接传逗号拼接字符串
- 壁纸列表查询当前支持 `name`（模糊）与 `type`（来源类型）过滤
- `attachConfig/edit` 部分字段（性能模式、壁纸音量/静音、任务栏透明）会实时生效，其余字段在壁纸窗口重建后生效
