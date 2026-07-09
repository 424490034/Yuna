import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { shell } from 'electron';
import { LogicFuncProps } from '../../router';

export type DesktopTrashFileRequest = {
  // info 需要移入回收站的本地文件路径列表
  paths: string[];
};

export type DesktopTrashFileResponse = {
  // info 是否移入回收站成功
  success: boolean;
  // info 已处理的本地文件路径列表
  paths: string[];
};

type DesktopTrashFileProps = LogicFuncProps<
  DesktopTrashFileResponse,
  DesktopTrashFileRequest
>;

// info PowerShell回收站移动脚本
const TrashFilePowerShellScript = `
Add-Type -AssemblyName Microsoft.VisualBasic
$targetPath = $args[0]
$item = Get-Item -LiteralPath $targetPath -Force
if ($item.PSIsContainer) {
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($targetPath, [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs, [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)
} else {
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($targetPath, [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs, [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)
}
`;

// info 规范化拖拽文件路径
const normalizeTrashFilePath = (filePath: string): string => {
  return path.normalize(filePath.replaceAll('/', path.sep));
};

// info 使用Windows系统回收站能力移动文件
const moveToWindowsRecycleBin = (filePath: string): Promise<void> => {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        TrashFilePowerShellScript,
        filePath,
      ],
      { windowsHide: true },
      (error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      },
    );
  });
};

// info 移动单个文件到系统回收站
const moveToRecycleBin = async (filePath: string): Promise<void> => {
  if (process.platform === 'win32') {
    await moveToWindowsRecycleBin(filePath);
    return;
  }

  await shell.trashItem(filePath);
};

// info 移动文件到回收站
export default async (props: DesktopTrashFileProps) => {
  const {
    requestBody: {
      body: { paths },
    },
  } = props;

  if (!Array.isArray(paths) || paths.length === 0) throw '文件路径未传入';

  const normalizedPaths = paths.map(normalizeTrashFilePath);

  normalizedPaths.forEach((filePath) => {
    if (!fs.existsSync(filePath)) throw '文件路径不存在';
  });

  await Promise.all(normalizedPaths.map(moveToRecycleBin));

  return {
    success: true,
    paths: normalizedPaths,
  };
};
