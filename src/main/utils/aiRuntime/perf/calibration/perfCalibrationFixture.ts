/**
 * perfCalibrationFixture — 压测用的临时会话库与工作区生成。
 *
 * 口径：
 * - 全部数据写入系统临时目录，调用方负责在结束时整体清理；
 * - 会话夹具复用真实会话写盘实现，索引探针可直接走真实同步链路；
 * - 工作区夹具生成真实源码文件，供 LSP 路由与协议换算读取；
 * - 文件数量按档位有界，避免压测本身产生无界磁盘与内存占用。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { writeSessionFile } from '../../ide/session/sessionJsonlCore';

/** 会话夹具 */
export interface SessionFixture {
  /** 会话根目录 */
  root: string;
  /** 会话文件数 */
  fileCount: number;
  /** 消息总数 */
  messageCount: number;
}

/** 工作区夹具 */
export interface WorkspaceFixture {
  /** 各根目录 */
  roots: string[];
  /** 源码文件路径 */
  files: string[];
}

/** 创建临时根目录 */
export function createCalibrationTempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-perf-calibration-'));
}

/**
 * 清理临时根目录（幂等）；Windows 下等待句柄释放后重试。
 * @param root 临时根目录
 */
export function disposeCalibrationTempRoot(root: string): void {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** 构造一条消息 entry */
function messageEntry(id: string, timestamp: number, content: string): object {
  return { id, parentId: null, timestamp, kind: 'message', role: 'user', content };
}

/** 会话夹具生成参数 */
export interface SessionFixtureOptions {
  /** 临时根目录 */
  baseDir: string;
  /** 夹具名 */
  name: string;
  /** 会话文件数 */
  fileCount: number;
  /** 每会话消息数 */
  messagesPerSession: number;
}

/**
 * 生成真实会话文件夹具。
 * @param options 夹具参数
 * @returns 会话夹具
 */
export async function createSessionFixture(options: SessionFixtureOptions): Promise<SessionFixture> {
  const { baseDir, name, fileCount, messagesPerSession } = options;
  const root = path.join(baseDir, name);
  fs.mkdirSync(root, { recursive: true });
  const safeCount = Math.max(1, Math.floor(fileCount));
  const safeMessages = Math.max(1, Math.floor(messagesPerSession));
  for (let index = 0; index < safeCount; index += 1) {
    const workspaceKey = `ws-${index % 5}`;
    const dir = path.join(root, workspaceKey);
    fs.mkdirSync(dir, { recursive: true });
    const entries = Array.from({ length: safeMessages }, (_, offset) =>
      messageEntry(
        `m-${index}-${offset}`,
        index * 1_000 + offset,
        `commonsmoke uniq${index} note ${offset}`,
      ),
    );
    await writeSessionFile(
      path.join(dir, `t-${index}.jsonl`),
      {
        threadId: `t-${index}`,
        workspaceKey,
        title: `Session ${index}`,
        createdAt: index,
      },
      entries,
    );
  }
  return { root, fileCount: safeCount, messageCount: safeCount * safeMessages };
}

/**
 * 生成真实源码工作区夹具（多根）。
 * @param baseDir 临时根目录
 * @param rootCount 根数量
 * @param filesPerRoot 每根文件数
 * @returns 工作区夹具
 */
export function createWorkspaceFixture(
  baseDir: string,
  rootCount: number,
  filesPerRoot: number,
): WorkspaceFixture {
  const safeRoots = Math.max(1, Math.floor(rootCount));
  const safeFiles = Math.max(1, Math.floor(filesPerRoot));
  const roots: string[] = [];
  const files: string[] = [];
  for (let rootIndex = 0; rootIndex < safeRoots; rootIndex += 1) {
    const root = path.join(baseDir, `root-${rootIndex}`);
    const sourceDir = path.join(root, 'src');
    fs.mkdirSync(sourceDir, { recursive: true });
    roots.push(root);
    for (let fileIndex = 0; fileIndex < safeFiles; fileIndex += 1) {
      const file = path.join(sourceDir, `module-${fileIndex}.ts`);
      fs.writeFileSync(
        file,
        `export const value${fileIndex} = ${fileIndex};\nexport function add${fileIndex}(left: number, right: number): number {\n  return left + right + ${fileIndex};\n}\n`,
        'utf-8',
      );
      files.push(file);
    }
  }
  return { roots, files };
}
