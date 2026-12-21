/**
 * 本地 LLM 模块选择对话框的主进程适配。
 *
 * 只负责调用系统打开对话框并返回契约中的选择对象，不注册 IPC、不保存选择结果。
 * dialog 调用通过可注入端口封装，便于测试替换。
 */

import { dialog } from 'electron';
import fs from 'node:fs/promises';
import type {
  BrowserWindow,
  OpenDialogOptions,
  OpenDialogReturnValue,
} from 'electron';
import {
  type LocalLlmModulePickResult,
  type LocalLlmModuleSelection,
} from '../../../shared/localLlm/contracts';

// 调用打开对话框所需的参数
export interface LocalLlmDialogShowInput {
  // 可选的父窗口
  window?: BrowserWindow;
  // 对话框配置
  options: OpenDialogOptions;
}

// 可注入的对话框端口
export interface LocalLlmDialogPort {
  // 打开系统对话框并返回原生结果
  showOpenDialog(
    input: LocalLlmDialogShowInput,
  ): Promise<OpenDialogReturnValue>;
}

// 选择模块对话框的可选参数
export interface LocalLlmPickModuleOptions {
  // 可选的父窗口
  window?: BrowserWindow;
  // 可注入的对话框端口；缺省使用 Electron dialog
  dialogPort?: LocalLlmDialogPort;
}

// 默认的对话框端口，直接调用 Electron 原生 dialog
export const electronLocalLlmDialogPort: LocalLlmDialogPort = {
  // 根据是否传入父窗口选择对应的重载
  showOpenDialog({ window, options }) {
    return window
      ? dialog.showOpenDialog(window, options)
      : dialog.showOpenDialog(options);
  },
};

// 从对话框结果中提取第一个路径；取消或空结果返回 null
function toPickedPath(result: OpenDialogReturnValue): string | null {
  if (result.canceled) {
    return null;
  }
  const [pickedPath] = result.filePaths;
  if (typeof pickedPath !== 'string' || pickedPath.length === 0) {
    return null;
  }
  return pickedPath;
}

// 弹出文件夹选择对话框并返回 folder 选择
export async function pickLocalLlmModuleFolder(
  options: LocalLlmPickModuleOptions = {},
): Promise<LocalLlmModulePickResult> {
  const dialogPort = options.dialogPort ?? electronLocalLlmDialogPort;
  const result = await dialogPort.showOpenDialog({
    window: options.window,
    options: {
      title: '选择本地 LLM 模块文件夹',
      buttonLabel: '选择文件夹',
      properties: ['openDirectory'],
    },
  });
  const pickedPath = toPickedPath(result);
  if (pickedPath === null) {
    return null;
  }
  const selection: LocalLlmModuleSelection = {
    kind: 'folder',
    path: pickedPath,
  };
  return selection;
}

// 弹出文件选择对话框并返回 file 选择，清单 JSON 由解析器按文件名识别
export async function pickLocalLlmModuleFile(
  options: LocalLlmPickModuleOptions = {},
): Promise<LocalLlmModulePickResult> {
  const dialogPort = options.dialogPort ?? electronLocalLlmDialogPort;
  const result = await dialogPort.showOpenDialog({
    window: options.window,
    options: {
      title: '选择本地 LLM 模块文件',
      buttonLabel: '选择文件',
      properties: ['openFile'],
      filters: [
        { name: '本地 LLM 模块', extensions: ['json', 'exe'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    },
  });
  const pickedPath = toPickedPath(result);
  if (pickedPath === null) {
    return null;
  }
  const selection: LocalLlmModuleSelection = { kind: 'file', path: pickedPath };
  return selection;
}

// 选择数据集输入文件并读取文本
export async function pickLocalLlmDatasetInputFile(
  options: LocalLlmPickModuleOptions = {},
): Promise<{ text: string; file: string } | null> {
  const dialogPort = options.dialogPort ?? electronLocalLlmDialogPort;
  const result = await dialogPort.showOpenDialog({
    window: options.window,
    options: {
      title: '选择数据集输入文件',
      buttonLabel: '选择文件',
      properties: ['openFile'],
      filters: [
        { name: '数据集输入', extensions: ['jsonl', 'csv', 'txt'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    },
  });
  const pickedPath = toPickedPath(result);
  if (pickedPath === null) return null;
  const stat = await fs.stat(pickedPath);
  if (stat.size > 20 * 1024 * 1024) throw new Error('文件太大（最多 20 MB）。');
  const text = await fs.readFile(pickedPath, 'utf8');
  return { text, file: pickedPath };
}
