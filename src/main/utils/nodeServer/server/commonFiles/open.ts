import fs from 'fs';
import { shell } from 'electron';
import { LogicFuncProps } from '../../router';
import { CommonFileActionResponse, CommonFileOpenRequest } from './types';
import { assertWithinCommonRoot, getCommonFileExt } from './utils';

// info 文件打开接口参数
export type CommonFileOpenProps = LogicFuncProps<
  CommonFileActionResponse,
  CommonFileOpenRequest
>;

// info 允许系统级打开的文件扩展名白名单
// info 防止通过 shell.openPath 远程启动 .bat/.exe/.ps1 等可执行文件导致 RCE
const allowedOpenExts = new Set([
  // info 图片
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.ico', '.avif',
  // info 视频
  '.mp4', '.mov', '.avi', '.mkv', '.wmv', '.flv', '.webm', '.m4v',
  // info 音频
  '.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.wma',
  // info 文档
  '.txt', '.md', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.pdf',
]);

// info 使用系统逻辑打开文件
export default async (props: CommonFileOpenProps) => {
  const {
    requestBody: {
      body: { path },
    },
  } = props;

  if (!path) throw '文件路径未传入';

  // info 安全校验：路径必须位于常用目录根之下，防止越权打开任意路径
  const safePath = assertWithinCommonRoot(path);

  if (!fs.existsSync(safePath)) throw '文件路径不存在';

  const stat = fs.statSync(safePath);

  // info 文件夹直接通过系统资源管理器打开
  if (stat.isDirectory()) {
    await shell.openPath(safePath);
    return { success: true };
  }

  // info 文件：仅允许白名单扩展名（防止可执行文件远程启动导致 RCE）
  const ext = getCommonFileExt(safePath);
  if (!allowedOpenExts.has(ext)) {
    throw '该文件类型不允许打开';
  }

  await shell.openPath(safePath);

  return {
    success: true,
  };
};
