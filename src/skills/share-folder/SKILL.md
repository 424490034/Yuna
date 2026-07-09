---
name: share-folder
description: |
  管理局域网共享文件夹，包括查看运行中的共享、启动指定共享、新增和编辑共享文件夹配置。通过调用本地 publicRouter API 操作数据，支持完整的共享文件夹生命周期管理。当用户需要共享文件、查看共享状态、启动或配置共享文件夹时使用此技能。
---

# 共享文件夹管理

通过本地 publicRouter API 管理局域网共享文件夹。

## 何时使用

- 用户询问"当前有哪些共享文件夹正在运行"
- 用户想共享一个文件或文件夹给局域网其他设备
- 用户需要启动/停止某个共享文件夹
- 用户需要修改共享文件夹的配置（名称、路径、自动启动等）
- 用户需要新增一个共享文件夹

## API 端点

### 获取运行中的共享列表

```
POST http://127.0.0.1:14520/public-api/public/share/folder/running/list
GET  http://127.0.0.1:14520/public-api/public/share/folder/running/list
```

无需参数，返回当前状态为 OPEN（运行中）的共享文件夹列表。

```bash
curl -X GET http://127.0.0.1:14520/public-api/public/share/folder/running/list
```

**响应字段：**

| 字段 | 类型 | 说明 |
|------|------|------|
| `list` | `ShareFolderModel[]` | 运行中的共享文件夹列表 |
| `total` | `number` | 运行中的共享文件夹数量 |

### 启动指定共享文件夹

```
POST http://127.0.0.1:14520/public-api/public/share/folder/start
```

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/share/folder/start \
  -H "Content-Type: application/json" \
  -d '{ "id": 1 }'
```

**请求参数：**

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `number` | ✅ | 要启动的共享文件夹ID |

### 新增共享文件夹

```
POST http://127.0.0.1:14520/public-api/public/share/folder/add
```

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/share/folder/add \
  -H "Content-Type: application/json" \
  -d '{
    "name": "我的共享",
    "fileType": "FOLDER",
    "sharePath": "D:/shared-files",
    "autoStart": 0,
    "routePrefix": "my-share"
  }'
```

**请求参数：**

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | `string` | ✅ | 共享文件夹名称，用于展示和标识 |
| `fileType` | `string` | ✅ | 共享类型，可选值：`FILE`(文件)、`FOLDER`(文件夹)、`ASSIGN_FOLDER`(指定文件夹) |
| `sharePath` | `string` | ✅ | 共享路径，本地绝对路径，如 `D:/shared-files` |
| `autoStart` | `0 \| 1` | ❌ | 是否自动启动，`0`=否(默认)，`1`=是 |
| `routePrefix` | `string` | ❌ | 路由前缀，用于生成下载链接，不传则自动生成 |
| `extendJson` | `string` | ❌ | 扩展配置JSON字符串，详见下方扩展配置说明 |

### 编辑共享文件夹配置

```
POST http://127.0.0.1:14520/public-api/public/share/folder/edit
```

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/share/folder/edit \
  -H "Content-Type: application/json" \
  -d '{
    "id": 1,
    "data": {
      "name": "更新后的名称",
      "sharePath": "D:/new-shared-path",
      "autoStart": 1
    }
  }'
```

**请求参数：**

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `number` | ✅ | 要编辑的共享文件夹ID |
| `data` | `object` | ✅ | 更新数据，字段同新增接口的请求参数 |

## 数据模型

### ShareFolderModel（完整模型）

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | `number` | 主键ID |
| `name` | `string` | 共享文件夹名称 |
| `status` | `string` | 运行状态：`WAIT`(等待)、`STOP`(停止)、`OPEN`(运行中) |
| `fileType` | `string` | 共享类型：`FILE`(文件)、`FOLDER`(文件夹)、`ASSIGN_FOLDER`(指定文件夹) |
| `sharePath` | `string` | 共享路径（本地绝对路径） |
| `autoStart` | `0 \| 1` | 是否自动启动（0=否，1=是） |
| `routePrefix` | `string` | 路由前缀（用于生成下载链接） |
| `extendJson` | `string?` | 扩展配置JSON字符串 |
| `createTime` | `number?` | 创建时间戳 |
| `updateTime` | `number?` | 更新时间戳 |
| `openFolderListen` | `0 \| 1?` | 文件夹监听状态（0=开启监听，1=关闭监听） |

### 扩展配置（extendJson 解析后）

| 字段 | 类型 | 说明 |
|------|------|------|
| `openUserOperate` | `0 \| 1` | 是否允许用户操作（0=允许，1=不允许） |
| `openClipboard` | `0 \| 1` | 是否开启剪贴板共享（0=开启，1=关闭） |

### fileType 枚举说明

| 值 | 说明 |
|----|------|
| `FILE` | 共享单个文件 |
| `FOLDER` | 共享整个文件夹 |
| `ASSIGN_FOLDER` | 共享指定文件夹（可选择性共享子目录） |

### status 枚举说明

| 值 | 说明 |
|----|------|
| `WAIT` | 等待中，尚未启动 |
| `STOP` | 已停止 |
| `OPEN` | 运行中，可被局域网访问 |

## 使用示例

### 查看当前运行中的共享

```bash
curl -X GET http://127.0.0.1:14520/public-api/public/share/folder/running/list
```

### 新增并启动一个共享文件夹

```bash
# 1. 新增共享文件夹
curl -X POST http://127.0.0.1:14520/public-api/public/share/folder/add \
  -H "Content-Type: application/json" \
  -d '{
    "name": "项目文档共享",
    "fileType": "FOLDER",
    "sharePath": "D:/project-docs",
    "autoStart": 1,
    "routePrefix": "project-docs"
  }'

# 2. 启动共享（如果未设置autoStart，需要手动启动）
curl -X POST http://127.0.0.1:14520/public-api/public/share/folder/start \
  -H "Content-Type: application/json" \
  -d '{ "id": 1 }'
```

### 修改共享文件夹配置

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/share/folder/edit \
  -H "Content-Type: application/json" \
  -d '{
    "id": 1,
    "data": {
      "name": "更新后的共享名称",
      "sharePath": "D:/new-path",
      "autoStart": 1
    }
  }'
```

### 新增带扩展配置的共享文件夹

```bash
curl -X POST http://127.0.0.1:14520/public-api/public/share/folder/add \
  -H "Content-Type: application/json" \
  -d '{
    "name": "带扩展配置的共享",
    "fileType": "FOLDER",
    "sharePath": "D:/shared-with-options",
    "extendJson": "{\"openUserOperate\":0,\"openClipboard\":0}"
  }'
```

## 注意事项

- `sharePath` 必须是本地存在的有效路径，启动共享前会校验路径是否存在
- `routePrefix` 用于生成局域网访问链接，建议使用简短有意义的英文标识
- `fileType` 为 `FILE` 时，`openFolderListen`、`openUserOperate`、`openClipboard` 配置无效
- `extendJson` 为 JSON 字符串格式，传入时需确保格式正确
- 启动共享文件夹后，局域网内其他设备可通过 HTTP 访问共享内容
- 已处于 `OPEN` 状态的共享文件夹重复启动会返回 `already running`
