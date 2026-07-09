# React B 站视频解析 Hooks

## 简介

这是一个基于 React 的自定义 hook，用于解析 B 站视频地址并提取视频信息，功能类似于原 Vue 项目中的视频解析弹框。

## 使用说明

### 安装依赖

```bash
npm install axios
# 或者
yarn add axios
```

### 基本使用

```typescript
import { useBilibiliParser } from './hooks/useBilibiliParser'

function VideoDownloader() {
  const { loading, error, data, urlType, parseUrl, reset } = useBilibiliParser()
  const [url, setUrl] = useState('')

  const handleParse = () => {
    parseUrl(url)
  }

  return (
    <div>
      <input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder='请输入B站视频地址'
      />
      <button onClick={handleParse} disabled={loading}>
        {loading ? '解析中...' : '解析'}
      </button>

      {error && <div style={{ color: 'red' }}>{error}</div>}

      {data && (
        <div>
          <h3>{data.title}</h3>
          <img src={data.cover} alt={data.title} style={{ width: 200 }} />
          <p>UP主: {data.up[0]?.name}</p>
          <p>时长: {data.duration}</p>

          <h4>可选清晰度:</h4>
          <select>
            {data.qualityOptions.map((q) => (
              <option key={q.value} value={q.value}>
                {q.label}
              </option>
            ))}
          </select>

          <h4>分P列表:</h4>
          {data.page.map((page) => (
            <div key={page.page}>
              <label>
                <input
                  type='checkbox'
                  defaultChecked={data.page.length === 1}
                />
                {page.title} ({page.duration})
              </label>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
```

### 支持的 URL 格式

- **普通视频**: `https://www.bilibili.com/video/BV1xx411c7mD`
- **番剧**: `https://www.bilibili.com/bangumi/play/ss12345`
- **番剧分集**: `https://www.bilibili.com/bangumi/play/ep12345`

### API 说明

#### useBilibiliParser()

返回一个包含以下属性的对象：

| 属性       | 类型                           | 说明                 |
| ---------- | ------------------------------ | -------------------- |
| `loading`  | boolean                        | 是否正在解析         |
| `error`    | string \| null                 | 错误信息             |
| `data`     | VideoData \| null              | 解析后的视频数据     |
| `urlType`  | string \| null                 | URL 类型（BV/ss/ep） |
| `parseUrl` | (url: string) => Promise<void> | 解析 URL 的函数      |
| `reset`    | () => void                     | 重置状态             |

#### VideoData 结构

```typescript
interface VideoData {
  id: string // 唯一ID
  title: string // 视频标题
  url: string // 原始URL
  bvid: string // BV号
  cid: number // 视频CID
  cover: string // 封面URL
  duration: string // 格式化时长
  up: UP[] // UP主信息
  qualityOptions: QualityItem[] // 可选清晰度
  page: Page[] // 分P信息
  video: Video[] // 视频流信息
  audio: Audio[] // 音频流信息
}
```

### 注意事项

1. **跨域问题**: 在浏览器环境中可能会遇到 CORS 限制，建议使用代理服务器
2. **反爬机制**: B 站有反爬机制，建议添加请求间隔
3. **数据完整性**: 部分视频可能无法获取完整信息
4. **法律合规**: 仅限个人学习使用，不得用于商业用途

### 错误处理

```typescript
const { error, parseUrl } = useBilibiliParser()

const handleParse = async () => {
  try {
    await parseUrl(url)
  } catch (err) {
    console.error('解析失败:', error)
  }
}
```

### 高级用法

#### 自定义请求配置

```typescript
// 如果需要自定义请求配置，可以扩展hook
const useCustomBilibiliParser = () => {
  const { parseUrl, ...rest } = useBilibiliParser()

  const customParse = async (url: string, customHeaders = {}) => {
    // 自定义逻辑
    await parseUrl(url)
  }

  return { parseUrl: customParse, ...rest }
}
```

#### 批量解析

```typescript
function BatchParser() {
  const { parseUrl, data, loading } = useBilibiliParser()
  const [urls, setUrls] = useState<string[]>([])
  const [results, setResults] = useState<VideoData[]>([])

  const parseAll = async () => {
    for (const url of urls) {
      await parseUrl(url)
      if (data) {
        setResults((prev) => [...prev, data])
      }
    }
  }

  return (
    <div>
      <button onClick={parseAll} disabled={loading}>
        批量解析
      </button>
      {results.map((video) => (
        <div key={video.id}>{video.title}</div>
      ))}
    </div>
  )
}
```
