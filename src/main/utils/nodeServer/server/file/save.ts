// info 通用文件保存 handler - 支持弹窗另存为和直接写入两种模式
import { dialog, BrowserWindow } from 'electron';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import type { LogicFuncProps } from '../../router';

// info 文件保存响应类型
interface FileSaveResponse {
  success: boolean;
  savedPath?: string;
  error?: string;
}

// info 文件保存请求类型
interface FileSaveRequest {
  content: string;
  defaultFileName?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

// info 弹窗另存为 - 弹出系统保存对话框让用户选择路径
export async function handleFileSaveAs(
  requestData: LogicFuncProps<FileSaveResponse, FileSaveRequest>,
): Promise<{ data: FileSaveResponse }> {
  const { requestBody } = requestData;
  const { body } = requestBody;
  const { content, defaultFileName, filters } = body;

  // info 校验内容不为空
  if (typeof content !== 'string') {
    return { data: { success: false, error: '文件内容不能为空' } };
  }

  const fileName = defaultFileName || 'export.txt';

  // info 构建保存对话框选项
  const dialogOptions: Electron.SaveDialogOptions = {
    defaultPath: join(homedir(), 'Downloads', fileName),
    filters: filters || [
      { name: 'Markdown', extensions: ['md'] },
      { name: 'Text', extensions: ['txt'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  };

  // info 获取当前窗口用于挂载对话框
  const parentWindow = BrowserWindow.getFocusedWindow() || undefined;
  const result = parentWindow
    ? await dialog.showSaveDialog(parentWindow, dialogOptions)
    : await dialog.showSaveDialog(dialogOptions);

  // info 用户取消保存
  if (result.canceled || !result.filePath) {
    return { data: { success: false } };
  }

  try {
    await writeFile(result.filePath, content, 'utf-8');
    return { data: { success: true, savedPath: result.filePath } };
  } catch (error) {
    return { data: { success: false, error: `写入文件失败: ${(error as Error).message}` } };
  }
}

// info 直接写入指定路径 - 不弹窗，直接写入
export async function handleFileWrite(
  requestData: LogicFuncProps<FileSaveResponse, FileSaveRequest & { filePath: string }>,
): Promise<{ data: FileSaveResponse }> {
  const { requestBody } = requestData;
  const { body } = requestBody;
  const { content, filePath } = body;

  // info 校验参数
  if (typeof content !== 'string') {
    return { data: { success: false, error: '文件内容不能为空' } };
  }
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { data: { success: false, error: '文件路径不能为空' } };
  }

  try {
    await writeFile(filePath, content, 'utf-8');
    return { data: { success: true, savedPath: filePath } };
  } catch (error) {
    return { data: { success: false, error: `写入文件失败: ${(error as Error).message}` } };
  }
}
