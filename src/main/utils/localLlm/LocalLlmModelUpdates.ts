/**
 * 已下载 Hugging Face 模型的更新检查：比较来源记录的 sha256/大小与远端文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import type {
  LocalLlmModelUpdateNotice,
  LocalLlmModelUpdateResponse,
} from '../../../shared/localLlm/contracts';
import { getHuggingFaceGgufModelFiles } from './LocalLlmHubDiscover';
import { readModelOrigins } from './LocalLlmModelOrigins';

// 检查已下载模型是否有远端更新
export async function checkLocalModelUpdates(
  modelsDir: string,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<LocalLlmModelUpdateResponse> {
  const origins = await readModelOrigins(modelsDir);
  const byRepo = new Map<string, typeof origins>();
  for (const origin of origins) {
    const list = byRepo.get(origin.repoId) ?? [];
    list.push(origin);
    byRepo.set(origin.repoId, list);
  }
  const notices: LocalLlmModelUpdateNotice[] = [];
  for (const [repoId, repoOrigins] of byRepo) {
    const remoteFiles = await getHuggingFaceGgufModelFiles({
      id: repoId,
      signal: options.signal,
      fetchImpl: options.fetchImpl,
    });
    for (const origin of repoOrigins) {
      const localPath = path.join(modelsDir, ...repoId.split('/'), ...origin.fileName.split('/'));
      if (!fs.existsSync(localPath)) {
        notices.push({
          repoId,
          fileName: origin.fileName,
          state: 'missing',
          remoteSizeBytes: null,
          remoteSha256: null,
        });
        continue;
      }
      const remote = remoteFiles.find((file) => file.name === origin.fileName);
      if (!remote) {
        notices.push({
          repoId,
          fileName: origin.fileName,
          state: 'removed',
          remoteSizeBytes: null,
          remoteSha256: null,
        });
        continue;
      }
      const hashChanged =
        origin.sha256 !== null && remote.sha256 !== null && origin.sha256 !== remote.sha256;
      const sizeChanged =
        origin.sha256 === null &&
        origin.sizeBytes !== null &&
        remote.sizeBytes !== null &&
        origin.sizeBytes !== remote.sizeBytes;
      notices.push({
        repoId,
        fileName: origin.fileName,
        state: hashChanged || sizeChanged ? 'update' : 'current',
        remoteSizeBytes: remote.sizeBytes,
        remoteSha256: remote.sha256,
      });
    }
  }
  return { checkedAt: Date.now(), notices };
}
