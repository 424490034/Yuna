/**
 * localEmbeddingModelPath — 本地 Embedding 模型可加载目录解析
 *
 * 口径：兼容直接目录、main 快照、master 快照；
 * 命中时返回绝对路径供 transformers 本地加载，未命中回退远端 repo 标识。
 */

import fs from 'node:fs';
import path from 'node:path';
import { LOCAL_MODELS } from './localModelCatalog';
import { EMBEDDING_MODELS_DIR } from './localModelPaths';

/** 解析本地 Embedding 模型可加载目录 */
export function resolveLocalEmbeddingModelRepo(options?: {
  modelsRootDir?: string;
  repo?: string;
  readyFile?: string;
}): string {
  const modelsRootDir = options?.modelsRootDir ?? EMBEDDING_MODELS_DIR;
  const repo = options?.repo ?? LOCAL_MODELS.embedding.repo;
  const readyFile = options?.readyFile ?? LOCAL_MODELS.embedding.readyFile;
  const base = path.join(modelsRootDir, ...repo.split('/'));
  const candidates = [base, path.join(base, 'main'), path.join(base, 'master')];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, 'onnx', readyFile)) ||
      fs.existsSync(path.join(dir, readyFile))
    ) {
      return dir;
    }
  }
  return repo;
}
