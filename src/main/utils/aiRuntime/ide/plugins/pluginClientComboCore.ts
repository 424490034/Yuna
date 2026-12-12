/**
 * pluginClientComboCore — 插件客户端组合脚本的拼装与内容寻址（纯核心，无 IO）。
 *
 * 官方 dsh-client-modules 的 combo 语义（宿主等价实现，U6 全套）：
 *   - 多个插件客户端入口按序拼成单份可执行脚本（分节注释分隔）
 *   - rev = 各入口 rev（artifactRevision：mtime+ctime+size 的 framedHash）按序再哈希
 *   - bundle 侧经 window.__ModuleLoader__.load 注册 factory，组合不影响注册语义
 *
 * 与官方差异（宿主边界内等价）：官方按包名寻址 + Node 流式拼接 + chunk 路由；
 * 宿主按 installDir+entry 对寻址 + 字符串拼接（渲染层 Blob 求值不变）。
 */
import { createHash } from 'node:crypto';

/** 组合资源输入（一个插件客户端入口） */
export interface ComboResourceInput {
  /** 寻址键（渲染层侧唯一；官方为包名，宿主为贡献键） */
  id: string;
  /** 入口绝对路径（主进程已校验落在插件根内） */
  absolutePath: string;
  /** 该入口自身的内容修订号（artifactRevision 十二位 hex；缺省记空串占位） */
  rev?: string;
}

/** 组合脚本拼装结果 */
export interface ComboScriptResult {
  /** 拼装后的可执行脚本全文 */
  script: string;
  /** 组合修订号（按序各入口 rev 再哈希；无任何入口提供 rev 时为空串） */
  rev: string;
  /** 参与组合的入口键（按序） */
  entries: string[];
}

/** 官方 client bundle 尾部 source-map trailer（tsdown 形态；组合前剥除） */
const SOURCE_MAP_TRAILER = /(?:\r?\n)?\/\/# sourceMappingURL=[^\r\n]*\s*$/;
/** 官方 sourceURL trailer（调试文件名标注；组合前剥除，节头重标） */
const SOURCE_URL_TRAILER = /(?:\r?\n)?\/\/# sourceURL=[^\r\n]*\s*$/;

/**
 * 计算组合修订号（官方 comboRevision 口径：framedHash('combo', [id, rev]*按序)）
 *
 * @param entries 按序的 [入口键, 入口 rev] 对
 * @returns 12 位 hex 组合修订号；全部入口无 rev 时为 undefined（组合不可寻址）
 */
export function computeComboRev(
  entries: ReadonlyArray<readonly [string, string | undefined]>,
): string | undefined {
  if (!entries.some((pair) => typeof pair[1] === 'string')) {
    return undefined;
  }
  const hash = createHash('sha1');
  hash.update('combo');
  hash.update('\0');
  // info 与官方一致：整表参与哈希（缺 rev 的入口记空串占位，保持位置敏感性）
  for (const [id, rev] of entries) {
    for (const part of [id, rev ?? '']) {
      hash.update(`${String(Buffer.byteLength(part))}:`);
      hash.update(part);
    }
  }
  return hash.digest('hex').slice(0, 12);
}

/**
 * 拼装组合脚本（官方 comboScript 语义：剥 trailer + 分节注释）
 *
 * @param resources 按序的组合资源（绝对路径已由调用方校验）
 * @param readSource 读源码函数（调用方注入 IO）
 * @returns 拼装结果；任一入口读取失败整体失败（官方 combo 同为全有全无语义）
 */
export function composeComboScript(
  resources: readonly ComboResourceInput[],
  readSource: (absolutePath: string) => string,
): ComboScriptResult {
  if (resources.length === 0) {
    throw new Error('combo-empty');
  }
  const sections: string[] = [];
  for (const resource of resources) {
    // info 官方 prepareSource：剥 sourceMappingURL/sourceURL trailer，保尾换行
    const raw = readSource(resource.absolutePath)
      .replace(SOURCE_MAP_TRAILER, '')
      .replace(SOURCE_URL_TRAILER, '');
    const source = raw.endsWith('\n') ? raw : `${raw}\n`;
    // info 节头重标 sourceURL：调试器把每节归位到组合 URL 的查询锚（官方节头等价物）
    sections.push(
      `//# sourceURL=${resource.id}${resource.rev ? `@${resource.rev}` : ''}\n${source}`,
    );
  }
  const rev = computeComboRev(resources.map((r) => [r.id, r.rev] as const)) ?? '';
  return {
    script: sections.join('\n'),
    rev,
    entries: resources.map((resource) => resource.id),
  };
}
