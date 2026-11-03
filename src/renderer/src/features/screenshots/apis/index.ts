import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

import {
  ScreenshotCaptureRequest,
  ScreenshotCaptureResponse,
} from '../../../../../main/utils/nodeServer/server/screenshot/capture';

import {
  ScreenshotSaveRequest,
  ScreenshotSaveResponse,
} from '../../../../../main/utils/nodeServer/server/screenshot/save';

import {
  ScreenshotCancelRequest,
  ScreenshotCancelResponse,
} from '../../../../../main/utils/nodeServer/server/screenshot/cancel';

import {
  ScreenshotCopyRequest,
  ScreenshotCopyResponse,
} from '../../../../../main/utils/nodeServer/server/screenshot/copy';

import {
  ScreenshotDisplaysRequest,
  ScreenshotDisplaysResponse,
} from '../../../../../main/utils/nodeServer/server/screenshot/displays';
import {
  ScreenshotWindowsRequest,
  ScreenshotWindowsResponse,
} from '../../../../../main/utils/nodeServer/server/screenshot/windows';

// 截图：捕获屏幕（打开并显示截图窗口，返回当前或指定显示器的截图）
export const useScreenshotCapture = () =>
  useRequest<ScreenshotCaptureResponse, ScreenshotCaptureRequest>(
    {
      url: NodeIPCServerUrl.ScreenshotCapture,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 截图：保存（支持显示保存对话框或直接钉图）
export const useScreenshotSave = () =>
  useRequest<ScreenshotSaveResponse, ScreenshotSaveRequest>(
    {
      url: NodeIPCServerUrl.ScreenshotSave,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 截图：复制到剪贴板（主进程原生写入，绕开渲染层 clipboard 权限限制）
export const useScreenshotCopy = () =>
  useRequest<ScreenshotCopyResponse, ScreenshotCopyRequest>(
    {
      url: NodeIPCServerUrl.ScreenshotCopy,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 截图：取消（隐藏并关闭截图窗口）
export const useScreenshotCancel = () =>
  useRequest<ScreenshotCancelResponse, ScreenshotCancelRequest>(
    {
      url: NodeIPCServerUrl.ScreenshotCancel,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 截图：获取所有显示器信息
export const useScreenshotGetDisplays = () =>
  useRequest<ScreenshotDisplaysResponse, ScreenshotDisplaysRequest>(
    {
      url: NodeIPCServerUrl.ScreenshotGetDisplays,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 截图：获取当前显示器窗口矩形列表
export const useScreenshotWindows = () =>
  useRequest<ScreenshotWindowsResponse, ScreenshotWindowsRequest>(
    {
      url: NodeIPCServerUrl.ScreenshotWindows,
      method: 'post',
    },
    {
      manual: true,
      autoCancel: false,
    },
  );
