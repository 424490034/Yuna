/**
 * petAvatar — 桌宠头像静态路由（GET /pet-avatar/:root）。
 *
 * 只服务 petPackScanner 扫描登记的 `<root>-avatar.png`（内置 + userData 双轨）；
 * 未登记 root / 文件不存在一律 404，不做任意路径读取。
 */
import fsp from 'node:fs/promises';
import type { LogicFuncProps } from '../../../router';
import { resolveAvatarFilePath } from '../../../../petDesktop/petPackScanner';
import { collectPetPacks } from './petAssets';

type Props = LogicFuncProps<unknown, unknown>;

/** GET /pet-avatar/:root — 校验登记项后返回头像 PNG 字节，否则 404 */
export default async function petAvatarFile(props: Props): Promise<void> {
  const req = props.requestBody;
  const res = props.responseBody;
  // info 每次请求重扫登记表：运行中装包可即时生效
  collectPetPacks();
  /** 路由尾参数 */
  const params = (req.params ?? {}) as Record<string, unknown>;
  const root = typeof params.root === 'string' ? params.root : '';
  /** 头像绝对路径（未登记/不存在为 null） */
  const filePath = resolveAvatarFilePath(root);
  if (!filePath) {
    res.status(404).json({ ok: false, error: 'avatar-not-found' });
    return;
  }
  try {
    const buffer = await fsp.readFile(filePath);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(buffer);
  } catch {
    res.status(404).json({ ok: false, error: 'avatar-not-found' });
  }
}
