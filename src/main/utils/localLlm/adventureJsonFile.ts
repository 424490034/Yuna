/**
 * Adventure 存档的原子 JSON 读写：损坏文件改名保留，写入串行且临时文件改名。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Windows 短暂锁定文件的错误码
const TRANSIENT = new Set(['EBUSY', 'EPERM', 'EACCES', 'EAGAIN', 'EMFILE', 'ENFILE']);

// 损坏文件改名后缀
export function corruptName(filePath: string, now = new Date()): string {
  return `${filePath}.corrupt-${now.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '')}`;
}

// 把损坏文件改名保留
async function setAside(filePath: string): Promise<void> {
  const target = corruptName(filePath);
  try {
    await fs.rename(filePath, target);
  } catch {
    await fs.copyFile(filePath, target).catch(() => undefined);
  }
  console.warn(`${filePath} 不是合法 JSON，已保留为 ${target} 并回落到默认值。`);
}

// 读取 JSON；缺失返回 fallback，损坏改名保留后返回 fallback
export async function readJson<T>(filePath: string, fallback: T): Promise<T> {
  let text: string;
  for (let attempt = 0; ; attempt += 1) {
    try {
      text = await fs.readFile(filePath, 'utf8');
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return fallback;
      if (!TRANSIENT.has(code ?? '') || attempt >= 5) throw error;
      await sleep(50 * (attempt + 1));
    }
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, '')) as T;
  } catch {
    await setAside(filePath);
    return fallback;
  }
}

// 每个路径的写入队列
const writeQueues = new Map<string, Promise<void>>();

// 原子写入 JSON：临时文件 + 改名
export function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const previous = writeQueues.get(filePath) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => doWrite(filePath, data));
  writeQueues.set(filePath, next);
  const cleanup = (): void => {
    if (writeQueues.get(filePath) === next) writeQueues.delete(filePath);
  };
  void next.then(cleanup, cleanup);
  return next;
}

// 执行一次写入
async function doWrite(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await writeTextAtomic(filePath, JSON.stringify(data, null, 2));
}

// 原子写入文本：临时文件 + 改名
async function writeTextAtomic(filePath: string, text: string): Promise<void> {
  const tmp = `${filePath}.${process.pid}.tmp`;
  const fh = await fs.open(tmp, 'w');
  try {
    await fh.writeFile(text, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fs.rename(tmp, filePath);
      return;
    } catch (error) {
      if (attempt >= 5) {
        await fs.rm(tmp, { force: true }).catch(() => undefined);
        throw error;
      }
      await sleep(50 * (attempt + 1));
    }
  }
}
