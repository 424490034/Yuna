// info WebKit 安装测试夹具：创建可返回指定版本的真实主机与临时目录
// info POSIX 使用 shell 脚本；Windows 改写真实 Node 可执行文件的版本常量

import fs from 'node:fs';
import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** 测试主机文件名（与生产解析保持一致） */
export const TEST_HOST_NAME = process.platform === 'win32' ? 'ABHost.exe' : 'ABHost';

/** 创建带前缀的临时目录 */
export async function makeWebkitTempDir(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/** 在指定目录写入可返回目标版本的真实主机，并返回主机路径 */
export async function writeFakeWebkitHost(
  dir: string,
  version: string,
): Promise<string> {
  await mkdir(dir, { recursive: true });
  /** 主机完整路径 */
  const hostPath = join(dir, TEST_HOST_NAME);
  if (process.platform === 'win32') {
    await writePatchedWindowsHost(hostPath, version);
    return hostPath;
  }
  await writeFile(hostPath, `#!/bin/sh\necho "ABKit ${version}"\n`, { mode: 0o755 });
  await chmod(hostPath, 0o755);
  return hostPath;
}

/** 写入版本记录文件 */
export async function writeVersionFile(
  dir: string,
  version: string,
  fileName = 'VERSION',
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, fileName), `${version}\n`, 'utf8');
}

/** 查找字节序列最后一次出现的位置 */
function findLastIndex(haystack: Buffer, needle: Buffer): number {
  /** 最近一次命中的位置 */
  let found = -1;
  /** 当前搜索游标 */
  let cursor = haystack.indexOf(needle);
  while (cursor >= 0) {
    found = cursor;
    cursor = haystack.indexOf(needle, cursor + 1);
  }
  return found;
}

/** 通过改写 Node 版本常量生成 Windows 真实主机 */
async function writePatchedWindowsHost(
  hostPath: string,
  version: string,
): Promise<void> {
  /** 原始 Node 可执行文件内容 */
  const binary = await fs.promises.readFile(process.execPath);
  /** 当前 Node 版本字节序列 */
  const marker = Buffer.from(process.version, 'ascii');
  /** 目标版本标签 */
  const label = `v${version}`;
  if (Buffer.byteLength(label) > marker.length) {
    throw new Error(`目标版本过长: ${label}`);
  }
  /** 等长替换字节（不足部分补零） */
  const replacement = Buffer.alloc(marker.length, 0);
  replacement.write(label, 'ascii');
  /** 真实版本常量位置 */
  const index = findLastIndex(binary, marker);
  if (index < 0) {
    throw new Error('未找到 Node 版本常量');
  }
  replacement.copy(binary, index);
  await writeFile(hostPath, binary);
}
