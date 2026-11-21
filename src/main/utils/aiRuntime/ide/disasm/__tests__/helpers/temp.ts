import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 创建临时目录 */
export function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `yuna-${prefix}-`));
}

/** 写入测试文件并返回路径 */
export function writeTempFile(dir: string, name: string, content: Buffer | string): string {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

/** 递归删除临时目录 */
export function removeTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

/** 将进程环境压缩为字符串字典 */
export function stringEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') {
      env[key] = value;
    }
  }
  return env;
}
