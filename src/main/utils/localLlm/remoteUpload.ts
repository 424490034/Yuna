/**
 * 上传本地文件到租用实例：脚本先建目录并以 cat 接收，数据经 stdin 流式发送。
 */
import fs from 'node:fs';
import path from 'node:path';
import { assertFileName, assertSlug, SshError } from './remoteSsh';
import type { ScriptRunner } from './remoteSsh';
import type { StdinSource } from '../../../shared/localLlm/remoteSshTypes';

// 单文件上传上限
export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024 * 1024;

// 上传目标描述
export interface UploadTarget {
  // 实例上的目录（家目录下 models/<folder>）
  folder: string;
  // 远端文件名（缺省 = 本地文件名）
  fileName?: string;
}

// 构造接收脚本：cat 到 .part 再原子改名
export function uploadReceiveScript(folder: string, fileName: string): string {
  const dir = assertSlug(folder);
  const name = assertFileName(fileName);
  const base = `$HOME/models/${dir}`;
  return [
    `mkdir -p ${base}`,
    `cat > ${base}/${name}.part || exit 4`,
    `test -s ${base}/${name}.part || { rm -f ${base}/${name}.part; exit 5; }`,
    `mv -f ${base}/${name}.part ${base}/${name}`,
    `echo "UPLOADED $(stat -c%s ${base}/${name})"`,
  ].join('\n');
}

// 上传一个本地文件；返回实例上的路径与字节数
export async function uploadFile(
  runner: ScriptRunner,
  rentalId: number,
  localPath: string,
  target: UploadTarget,
  opts: { timeoutMs?: number; onProgress?: (sent: number) => void } = {},
): Promise<{ remotePath: string; bytes: number }> {
  const stat = await fs.promises.stat(localPath).catch(() => null);
  if (!stat || !stat.isFile()) throw new SshError('transport', 'The local file was not found.');
  if (stat.size > MAX_UPLOAD_BYTES) {
    throw new SshError('transport', 'The file is larger than the 32 GB upload limit.');
  }
  const fileName = target.fileName || path.basename(localPath);
  const script = uploadReceiveScript(target.folder, fileName);
  let sent = 0;
  const source = fs.createReadStream(localPath);
  const result = await runner.run(rentalId, script, {
    // 包一层进度计数（结构化流，满足 StdinSource）
    stdin: {
      pipe: (dest) => {
        source.on('data', (chunk: string | Buffer) => {
          const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          sent += buf.length;
          opts.onProgress?.(sent);
          dest.write(new Uint8Array(buf));
        });
        return dest;
      },
      on: (event, cb) => source.on(event, cb as (...args: unknown[]) => void),
    },
    timeoutMs: opts.timeoutMs ?? 1_800_000,
  });
  if (result.code !== 0) {
    throw new SshError('transport', `Upload failed on the instance (exit ${result.code}).`);
  }
  const match = /UPLOADED (\d+)/.exec(result.stdout);
  const bytes = match ? Number(match[1]) : stat.size;
  if (!Number.isFinite(bytes)) throw new SshError('transport', 'Upload result was unreadable.');
  return { remotePath: `~/models/${target.folder}/${fileName}`, bytes };
}

// 为后台操作构造上传脚本与数据流
export async function uploadInputs(
  localPath: string,
  folder: string,
  fileName?: string,
): Promise<{ script: string; stdin: StdinSource; size: number; remotePath: string }> {
  const stat = await fs.promises.stat(localPath).catch(() => null);
  if (!stat || !stat.isFile()) throw new SshError('transport', 'The local file was not found.');
  if (stat.size > MAX_UPLOAD_BYTES) {
    throw new SshError('transport', 'The file is larger than the 32 GB upload limit.');
  }
  const name = fileName || path.basename(localPath);
  const source = fs.createReadStream(localPath);
  return {
    script: uploadReceiveScript(folder, name),
    stdin: {
      pipe: (dest) => {
        source.on('data', (chunk: string | Buffer) =>
          dest.write(typeof chunk === 'string' ? new Uint8Array(Buffer.from(chunk)) : new Uint8Array(chunk)),
        );
        return dest;
      },
      on: (event, cb) => source.on(event, cb as (...args: unknown[]) => void),
    },
    size: stat.size,
    remotePath: `~/models/${folder}/${name}`,
  };
}
