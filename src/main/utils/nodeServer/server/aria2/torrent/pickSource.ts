import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { dialog } from 'electron';
import type { LogicFuncProps } from '../../../router';
import {
  isRecord,
  TorrentError,
  type TorrentSourceKind,
} from '../../../../torrent/types';
import { setTorrentSourceSelection } from './session';

/** 选择来源请求 */
export interface PickTorrentSourceRequest {
  /** 来源类型 */
  kind: TorrentSourceKind;
}

/** 选择来源响应 */
export interface PickTorrentSourceResponse {
  /** 规范化路径 */
  path: string;
  /** 展示名称 */
  name: string;
  /** 来源类型 */
  kind: TorrentSourceKind;
}

type PickTorrentSourceProps = LogicFuncProps<
  PickTorrentSourceRequest,
  PickTorrentSourceResponse | null
>;

/**
 * 选择种子来源
 * @param props 请求上下文
 * @returns 选择结果
 */
export default async function pickTorrentSource({
  requestBody,
  mainWindow,
}: PickTorrentSourceProps): Promise<PickTorrentSourceResponse | null> {
  const body = requestBody.body;
  if (!isRecord(body) || (body.kind !== 'file' && body.kind !== 'directory')) {
    throw new TorrentError('invalid-source', '来源类型无效');
  }
  const kind = body.kind;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: kind === 'file' ? '选择要创建种子的文件' : '选择要创建种子的目录',
    properties: [kind === 'file' ? 'openFile' : 'openDirectory'],
  });
  if (result.canceled || !result.filePaths[0]) {
    return null;
  }
  const rawPath = result.filePaths[0];
  const rawStat = await lstat(rawPath);
  if (rawStat.isSymbolicLink()) {
    throw new TorrentError('symbolic-link', '不支持选择符号链接');
  }
  const sourcePath = await realpath(rawPath);
  const stat = await lstat(sourcePath);
  if (kind === 'file' ? !stat.isFile() : !stat.isDirectory()) {
    throw new TorrentError('invalid-source', '所选来源类型不匹配');
  }
  setTorrentSourceSelection(mainWindow, {
    path: sourcePath,
    kind,
    picked: { path: sourcePath, dev: stat.dev, ino: stat.ino },
  });
  return {
    path: sourcePath,
    name: path.basename(sourcePath),
    kind,
  };
}
