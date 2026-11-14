import path from 'node:path';
import { dialog } from 'electron';
import type { LogicFuncProps } from '../../../router';
import {
  getTorrentArtifact,
  getTorrentJobSource,
  releaseTorrentJob,
} from '../../../../torrent/jobManager';
import { saveTorrentFile } from '../../../../torrent/save';
import {
  isRecord,
  TorrentError,
  type TorrentExportResult,
} from '../../../../torrent/types';
import { seedTorrent } from './seed';

/** 导出种子请求 */
export interface ExportTorrentRequest {
  /** 作业标识 */
  id: string;
  /** 是否创建后做种 */
  seed: boolean;
}

type ExportTorrentProps = LogicFuncProps<
  ExportTorrentRequest,
  TorrentExportResult | null
>;

/**
 * 导出种子文件
 * @param props 请求上下文
 * @returns 导出结果
 */
export default async function exportTorrent({
  requestBody,
  mainWindow,
}: ExportTorrentProps): Promise<TorrentExportResult | null> {
  const body = requestBody.body;
  if (
    !isRecord(body) ||
    typeof body.id !== 'string' ||
    !body.id ||
    typeof body.seed !== 'boolean'
  ) {
    throw new TorrentError('invalid-options', '导出参数无效');
  }
  const artifact = getTorrentArtifact(body.id);
  const source = getTorrentJobSource(body.id);
  if (!artifact || !source) {
    throw new TorrentError('invalid-options', '作业尚未完成或已过期');
  }
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '保存种子文件',
    defaultPath: path.join(
      path.dirname(source.sourcePath),
      `${artifact.name}.torrent`,
    ),
    filters: [{ name: 'BitTorrent', extensions: ['torrent'] }],
  });
  if (result.canceled || !result.filePath) {
    return null;
  }
  const savedPath = await saveTorrentFile({
    bytes: artifact.bytes,
    sourcePath: source.sourcePath,
    directory: source.directory,
    targetPath: result.filePath,
  });
  releaseTorrentJob(body.id);
  if (!body.seed) {
    return { path: savedPath, seeding: 'not-requested' };
  }
  try {
    await seedTorrent({ bytes: artifact.bytes, sourcePath: source.sourcePath });
    return { path: savedPath, seeding: 'submitted' };
  } catch {
    return { path: savedPath, seeding: 'failed' };
  }
}
