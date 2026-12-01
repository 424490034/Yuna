/**
 * petMemes — 桌宠表情贴纸静态路由（GET /pet-meme/:root/:file）
 *
 * 仅放行经 petPackScanner 扫描登记了 `<root>-memes/` 目录的 root，
 * 严格按 root 目录查文件：查不到 / 目录穿越 / 未登记 root 一律 404，绝不回落其他 root。
 */
import fsp from 'node:fs/promises';
import { collectPetPacks } from './petAssets';
import { resolveMemeFilePath } from '../../../../petDesktop/petPackScanner';
import type { LogicFuncProps } from '../../../router';

type Props = LogicFuncProps<unknown, unknown>;

/** 按扩展名回 Content-Type（png 贴纸为主，未知扩展走八位流） */
function contentTypeOf(file: string): string {
  if (file.toLowerCase().endsWith('.png')) {
    return 'image/png';
  }
  return 'application/octet-stream';
}

/** GET /pet-meme/:root/:file — 校验登记与存在性后回 200 文件字节，否则 404 */
export default async function petMemeFile(props: Props): Promise<void> {
  const req = props.requestBody;
  const res = props.responseBody;
  // info 每次请求重扫一次登记表，保证新装包即时可见（目录小、开销可忽略）
  collectPetPacks();
  /** 路由段参数（:root / :file） */
  const params = (req.params ?? {}) as Record<string, unknown>;
  const root = typeof params.root === 'string' ? params.root : '';
  const file = typeof params.file === 'string' ? params.file : '';
  const filePath = resolveMemeFilePath(root, file);
  if (!filePath) {
    res.status(404).json({ ok: false, error: 'meme-not-found' });
    return;
  }
  try {
    const buffer = await fsp.readFile(filePath);
    res.setHeader('Content-Type', contentTypeOf(file));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(buffer);
  } catch {
    res.status(404).json({ ok: false, error: 'meme-not-found' });
  }
}
