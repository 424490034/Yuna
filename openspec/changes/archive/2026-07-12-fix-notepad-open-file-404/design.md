## 修复方案

### 问题根因

`NotepadContent.tsx` 使用 `import axios from 'axios'` 导入全局 axios 实例，但该实例没有配置 `baseURL`。nodeServer 的 Express 路由挂载在 `/api` 前缀下（`nodeServer/index.ts` 第 219 行：`app.use('/api', ..., registerRouter(...))`）。

项目已配置 `axiosInstance`（`setupAxios.ts`），其 `baseURL` 为 `http://localhost:{port}/api`。但 NotepadContent 直接使用裸 `axios`，导致请求发送到 `http://localhost:{port}/notepad/read-file` 而非 `http://localhost:{port}/api/notepad/read-file`，返回 404。

### 修复步骤

1. 将 `NotepadContent.tsx` 中的 `import axios from 'axios'` 替换为 `import { axiosInstance as axios } from '../../../setupAxios'`
2. 其他代码不变，因为 `axiosInstance` 的 API 与 `axios` 完全兼容

### 验证方式

- 构建项目后，打开 Notepad → 文件 → 打开 → 选择本地文件 → 确认文件内容正确显示
- 保存文件功能也应正常（同一个 axios 实例问题影响写文件接口）