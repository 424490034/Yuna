// check-gate 真实 effects 装配：git / 文件系统 / 子进程能力的生产实现。
//
// 从 check-gate.ts 拆出以便集成测试直接对临时仓库验证（见 check-gate-effects.test.ts）。
// 关键点：git 路径列表一律走 -z（NUL 分隔、不加引号转义），
// 否则 core.quotepath 默认开启时中文路径被 C 转义，statSync 永远失败、内容哈希退化为常量。
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

import { BASELINE_PATTERN, parseGitPathOutput, type GateEffects } from './check-gate-core';

/**
 * 执行 git 命令并按行返回 stdout（仅用于 rev-parse 等非路径输出）
 * @param root 仓库根目录
 * @param args git 参数列表
 */
function gitLines(root: string, args: string[]): string[] {
  const stdout = execFileSync('git', args, {
    cwd: root,
    // stderr 丢弃：CRLF 等告警不影响变更集语义
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return stdout
    .toString('utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * 执行 git 命令并返回 -z 模式的 NUL 分隔路径列表（非 ASCII 路径原样保留）
 * @param root 仓库根目录
 * @param args git 参数列表（首元素为子命令）
 */
function gitPaths(root: string, args: string[]): string[] {
  const stdout = execFileSync('git', args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return parseGitPathOutput(stdout.toString('utf8'));
}

/**
 * 构造真实 effects 装配
 * @param root 仓库根目录
 */
export function createEffects(root: string): GateEffects {
  // 指纹记录文件路径（随仓库 node_modules 缓存隔离，天然 gitignore）
  const recordPath = join(root, 'node_modules', '.cache', 'check-gate', 'record.json');

  /** 相对基线列出工作区变更文件（-z 输出；基线形态校验防 git 选项注入） */
  const listDiffPaths = (baseline: string): string[] => {
    if (!BASELINE_PATTERN.test(baseline)) {
      throw new Error(`非法基线（非十六进制 commit id）：${baseline}`);
    }
    return gitPaths(root, ['diff', '--name-only', '-z', baseline]);
  };

  /** 列出未跟踪文件（-z 输出；排除 gitignore 命中项） */
  const listUntrackedPaths = (): string[] =>
    gitPaths(root, ['ls-files', '--others', '--exclude-standard', '-z']);

  /** 计算文件内容 sha256；磁盘缺失或非普通文件返回 null（由调用方记为删除标记） */
  const hashFile = (path: string): string | null => {
    // 拒绝绝对路径注入（git 不会输出，防御记录/参数污染）
    if (isAbsolute(path)) return null;
    try {
      const stats = statSync(join(root, path));
      // 子模块指针等目录型条目无文件内容可哈希，统一按缺失处理（检查任务本身也不消费其内容）
      if (!stats.isFile()) return null;
      return createHash('sha256').update(readFileSync(join(root, path))).digest('hex');
    } catch {
      return null;
    }
  };

  /** 读取指纹记录文件原始内容，不存在返回 null */
  const readRecord = (): string | null => {
    try {
      return readFileSync(recordPath, 'utf8');
    } catch {
      return null;
    }
  };

  /** 写入指纹记录（父目录不存在时自动创建） */
  const writeRecord = (raw: string): void => {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, raw, 'utf8');
  };

  /**
   * 执行快速门禁，返回退出码；输出直通当前终端。
   * 直接以 node 启动 check-parallel（check:fast 脚本本体），省去 pnpm 包装层开销；
   * 其内部子任务经 spawnPlan 调 pnpm，继承本进程 PATH（pre-commit hook 已导出）。
   */
  const runChecks = (): number => {
    const result = spawnSync(process.execPath, [join(root, 'scripts', 'check-parallel.mjs'), '--fast'], {
      cwd: root,
      stdio: 'inherit',
    });
    return typeof result.status === 'number' ? result.status : 1;
  };

  return {
    readRecord,
    writeRecord,
    getHead: () => gitLines(root, ['rev-parse', 'HEAD'])[0],
    listDiffPaths,
    listUntrackedPaths,
    hashFile,
    runChecks,
    now: () => new Date().toISOString(),
    log: (message: string) => console.log(message),
  };
}
