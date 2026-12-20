/**
 * Discover 下载来源记录：保存从 Hugging Face 下载的模型仓库/文件与 sha256，供更新检查使用。
 */
import fs from 'node:fs';
import path from 'node:path';

// 模型下载来源
export interface LocalLlmModelOrigin {
  // Hugging Face 仓库 ID
  repoId: string;
  // 仓库内文件名
  fileName: string;
  // 下载时的 sha256
  sha256: string | null;
  // 下载时的字节数
  sizeBytes: number | null;
  // 下载时间戳
  downloadedAt: number;
}

// 来源记录文件名
const ORIGINS_FILE_NAME = '.yuna-model-origins.json';

// 读取来源记录；文件不存在或格式非法时返回空列表
export async function readModelOrigins(modelsDir: string): Promise<LocalLlmModelOrigin[]> {
  try {
    const raw = await fs.promises.readFile(path.join(modelsDir, ORIGINS_FILE_NAME), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is LocalLlmModelOrigin =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as LocalLlmModelOrigin).repoId === 'string' &&
        typeof (item as LocalLlmModelOrigin).fileName === 'string',
    );
  } catch {
    return [];
  }
}

// 写入或更新一条来源记录（按 repoId + fileName 去重）
export async function recordModelOrigin(
  modelsDir: string,
  origin: LocalLlmModelOrigin,
): Promise<void> {
  const origins = await readModelOrigins(modelsDir);
  const index = origins.findIndex(
    (item) => item.repoId === origin.repoId && item.fileName === origin.fileName,
  );
  if (index >= 0) {
    origins[index] = origin;
  } else {
    origins.push(origin);
  }
  const target = path.join(modelsDir, ORIGINS_FILE_NAME);
  await fs.promises.mkdir(modelsDir, { recursive: true });
  await fs.promises.writeFile(target, `${JSON.stringify(origins, null, 2)}\n`, 'utf8');
}
