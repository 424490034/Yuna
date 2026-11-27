/**
 * petAssets — 桌宠皮肤素材静态路由（GET /pet/asset/:root/:file）
 *
 * 仅放行经 petPackScanner 扫描登记的 root（userData/pet + 内置 assets/pet 双轨），
 * 严格按 root 目录查文件：查不到 / 目录穿越 / 未登记 root 一律 404，绝不回落其他 root。
 * root=main 的内置主宠物素材走渲染层本地 glob，不经本路由。
 */
import { app } from 'electron';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { LogicFuncProps } from '../../../router';
import {
  resolveAssetFilePath,
  scanPetPacks,
} from '../../../../petDesktop/petPackScanner';
import type { PetPackEntry } from '../../../../petDesktop/petPackScanner';

type Props = LogicFuncProps<unknown, unknown>;

/** 内置皮肤包目录（assets/animations 同级约定，缺失时静默跳过） */
function builtinPetRoot(): string {
  return path.join(app.getAppPath(), 'assets', 'pet');
}

/** 用户皮肤包目录（userData/pet） */
function userPetRoot(): string {
  return path.join(app.getPath('userData'), 'pet');
}

/** 重新扫描双轨皮肤包并返回合法列表（内置目录缺失只回 userData，不报错） */
export function collectPetPacks(): PetPackEntry[] {
  try {
    return scanPetPacks(userPetRoot(), builtinPetRoot()).packs;
  } catch {
    // info 扫描失败不阻断设置快照，仅返回空列表
    return [];
  }
}

/** 按扩展名回 Content-Type（webm 视频为主，未知扩展走八位流） */
function contentTypeOf(file: string): string {
  if (file.toLowerCase().endsWith('.webm')) {
    return 'video/webm';
  }
  return 'application/octet-stream';
}

/** GET /pet/asset/:root/:file — 校验登记与存在性后回 200 文件字节，否则 404 */
export default async function petAssetFile(props: Props): Promise<void> {
  const req = props.requestBody;
  const res = props.responseBody;
  // info 每次请求重扫一次登记表，保证新装包即时可见（目录小、开销可忽略）
  collectPetPacks();
  /** 路由段参数（:root / :file） */
  const params = (req.params ?? {}) as Record<string, unknown>;
  const root = typeof params.root === 'string' ? params.root : '';
  const file = typeof params.file === 'string' ? params.file : '';
  const filePath = resolveAssetFilePath(root, file);
  if (!filePath) {
    res.status(404).json({ ok: false, error: 'asset-not-found' });
    return;
  }
  try {
    const buffer = await fsp.readFile(filePath);
    res.setHeader('Content-Type', contentTypeOf(file));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(buffer);
  } catch {
    res.status(404).json({ ok: false, error: 'asset-not-found' });
  }
}
