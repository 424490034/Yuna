// info 文件选择对话框 handler - 打开系统文件选择器，支持多选和文件类型过滤
import { dialog, BrowserWindow } from 'electron';
import type { LogicFuncProps } from '../../router';

// info 文件选择响应类型
interface FileSelectResponse {
  success: boolean;
  filePaths?: string[];
  canceled?: boolean;
  error?: string;
}

// info 文件选择请求类型
interface FileSelectRequest {
  // info 文件类型过滤器（可选）
  filters?: Array<{ name: string; extensions: string[] }>;
  // info 是否允许多选（默认 true）
  multiSelections?: boolean;
  // info 对话框标题
  title?: string;
  // info 默认路径
  defaultPath?: string;
}

// info 打开系统文件选择对话框
export async function handleFileSelect(
  requestData: LogicFuncProps<FileSelectResponse, FileSelectRequest>,
): Promise<{ data: FileSelectResponse }> {
  const { requestBody } = requestData;
  const { body } = requestBody;
  const { filters, multiSelections = true, title, defaultPath } = body;

  // info 构建对话框选项
  const dialogOptions: Electron.OpenDialogOptions = {
    title: title || '选择文件',
    properties: [
      ...(multiSelections ? ['multiSelections' as const] : []),
      'openFile' as const,
    ],
    filters: filters || [
      { name: 'All Files', extensions: ['*'] },
    ],
  };

  if (defaultPath) {
    dialogOptions.defaultPath = defaultPath;
  }

  try {
    // info 获取当前窗口用于挂载对话框
    const parentWindow = BrowserWindow.getFocusedWindow() || undefined;
    const result = parentWindow
      ? await dialog.showOpenDialog(parentWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled) {
      return { data: { success: false, canceled: true } };
    }

    return { data: { success: true, filePaths: result.filePaths } };
  } catch (error) {
    return { data: { success: false, error: `打开文件对话框失败: ${(error as Error).message}` } };
  }
}