/**
 * gitignoreCascadeCore — 嵌套 .gitignore 级联忽略判定。
 * 按目录懒加载 .gitignore（每目录缓存 in-flight 加载 Promise，保证每目录仅读取一次），
 * 沿「根 → 深」逐层用各层模式裁决（深层 unignored 推翻浅层 ignored）；
 * 目录条目以尾 '/' 参与匹配；判定 IO 经适配层注入（测试用内存实现）。
 */

import { readFile } from 'node:fs/promises';

import ignore from 'ignore';

/** .gitignore 读取适配层（null = 不存在/不可读） */
export interface GitignoreIo {
  /** 读取绝对路径文件内容（utf-8）；失败返回 null */
  readFile(absPath: string): Promise<string | null>;
}

/** 级联忽略判定器 */
export interface GitignoreCascade {
  /**
   * 判定相对根的路径是否被忽略。
   * @param relPath 相对根的路径（正斜杠/反斜杠均可）
   * @param isDir 目标是否为目录（目录按尾 '/' 匹配）
   */
  isIgnored(relPath: string, isDir: boolean): Promise<boolean>;
}

/** 默认 fs 读取实现（生产消费方共用；测试注入内存实现） */
export const fsGitignoreIo: GitignoreIo = {
  async readFile(absPath) {
    try {
      return await readFile(absPath, 'utf-8');
    } catch {
      return null;
    }
  },
};

/** ignore 实例类型（ignore 包工厂返回值） */
type IgnoreInstance = ReturnType<typeof ignore>;

/**
 * 创建级联判定器。
 * @param root 判定根绝对路径（relPath 均相对它）
 * @param io .gitignore 读取适配层
 */
export function createGitignoreCascade(root: string, io: GitignoreIo): GitignoreCascade {
  const normalizedRoot = root.replace(/\\/g, '/').replace(/\/+$/, '');
  // info 每目录 ignore 实例的 in-flight 加载缓存（key=目录相对根路径，根为 ''；值 null=该层无 .gitignore）
  const matchers = new Map<string, Promise<IgnoreInstance | null>>();

  /** 懒加载指定目录的 .gitignore 实例（并发调用共享同一次读取） */
  async function matcherFor(dirRel: string): Promise<IgnoreInstance | null> {
    const cached = matchers.get(dirRel);
    if (cached !== undefined) {
      return cached;
    }
    const load: Promise<IgnoreInstance | null> = (async () => {
      const abs = dirRel ? `${normalizedRoot}/${dirRel}/.gitignore` : `${normalizedRoot}/.gitignore`;
      const content = await io.readFile(abs);
      if (content === null) {
        return null;
      }
      // info 构造器不收 pattern 数组，必须经 add 注入
      return ignore().add(content);
    })();
    matchers.set(dirRel, load);
    try {
      return await load;
    } catch (error) {
      // info 加载失败（注入的 Io 可能抛错）：清缓存以保留下次重试的懒加载语义
      if (matchers.get(dirRel) === load) {
        matchers.delete(dirRel);
      }
      throw error;
    }
  }

  return {
    async isIgnored(relPath, isDir) {
      const rel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
      if (rel === '' || rel === '.') {
        return false;
      }
      const segments = rel.split('/');
      // info 层级链：根 '' → 条目父目录（条目自身目录的 .gitignore 不作用于条目）
      const dirs: string[] = [''];
      for (let i = 0; i < segments.length - 1; i += 1) {
        dirs.push(segments.slice(0, i + 1).join('/'));
      }
      // info 根→深逐层裁决：ignored 置真、unignored 推翻为假、无意见保持原判
      let verdict = false;
      for (const dirRel of dirs) {
        const instance = await matcherFor(dirRel);
        if (!instance) {
          continue;
        }
        const sub = dirRel === '' ? rel : rel.slice(dirRel.length + 1);
        const probe = isDir ? `${sub}/` : sub;
        const result = instance.test(probe);
        if (result.ignored) {
          verdict = true;
        }
        if (result.unignored) {
          verdict = false;
        }
      }
      return verdict;
    },
  };
}
