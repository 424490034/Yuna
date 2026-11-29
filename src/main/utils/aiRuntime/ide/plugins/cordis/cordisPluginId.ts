/**
 * cordisPluginId — 由插件安装目录派生稳定运行时插件 id（纯函数，无运行时依赖）。
 *
 * 供激活编排与运行态聚合共用：同一个安装目录在任何模块里都能算出同一个 id，
 * 从而把 cordis 运行时贡献归并回对应的磁盘插件视图（面板不出现重复插件卡片）。
 */
import crypto from 'node:crypto';
import path from 'node:path';

/** id 派生前缀 */
const PLUGIN_ID_PREFIX = 'cordis-';

/** 摘要截取长度（12 位十六进制，碰撞概率与可读性平衡） */
const DIGEST_LENGTH = 12;

/**
 * 由安装目录派生稳定插件 id（跨会话一致，同名不同域不冲突）
 *
 * @param installDir 插件安装目录
 * @returns 插件 id
 */
export function cordisPluginIdFor(installDir: string): string {
  const digest = crypto
    .createHash('sha1')
    .update(path.resolve(installDir))
    .digest('hex')
    .slice(0, DIGEST_LENGTH);
  return `${PLUGIN_ID_PREFIX}${digest}`;
}
