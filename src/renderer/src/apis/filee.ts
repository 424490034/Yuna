// info Filee 桌面渲染层 API hooks
// info 供 wallpaper 拖入转换使用，复用 nodeServer POST 通道

import { useRequest } from '../hooks/useRequest'
import { NodeIPCServerUrl } from '../consts/request'
import type {
  FileeCliSnapshot,
  FileeConvertBody,
  FileeFormatsResponse,
} from '../../../shared/types/filee'

// info 空请求体
type EmptyBody = Record<string, never>

// info 查询 CLI 安装状态
export const useFileeCliStatus = () =>
  useRequest<FileeCliSnapshot, EmptyBody>(
    { url: NodeIPCServerUrl.FileeCliStatus, method: 'post' },
    { manual: true },
  )

// info 查询格式清单（可传源文件求目标交集）
export const useFileeFormats = () =>
  useRequest<FileeFormatsResponse, { sources?: string[] }>(
    { url: NodeIPCServerUrl.FileeFormats, method: 'post' },
    { manual: true },
  )

// info 提交转换任务
export const useFileeConvert = () =>
  useRequest<{ taskId: string; status: string }, FileeConvertBody>(
    { url: NodeIPCServerUrl.FileeConvert, method: 'post' },
    { manual: true },
  )
