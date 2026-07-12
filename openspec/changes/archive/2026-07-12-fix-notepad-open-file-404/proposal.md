## Why

Notepad 点击"打开文件"时，通过文件选择对话框选中文件后，请求 `NodeIPCServerUrl.NotepadReadFile` 接口返回 404，导致无法读取本地文件内容。

## What Changes

- 修复 `NotepadContent.tsx` 中 `NotepadReadFile` 和 `NotepadWriteFile` 请求的 404 错误
- 将 `import axios from 'axios'` 替换为使用已配置 baseURL 的 `axiosInstance`

## Capabilities

### New Capabilities
- (无)

### Modified Capabilities
- (无)

## Impact

- `src/renderer/src/features/notepad/NotepadContent.tsx` — 修改 axios 导入来源