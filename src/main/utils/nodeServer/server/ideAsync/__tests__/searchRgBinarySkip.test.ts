/**
 * rg 二进制文件过滤防回归：封装层保持 rg 默认行为——含 NUL 字节的二进制文件
 * 不作为文本搜索（不引入 --binary / --text / -a / --null-data 开关），
 * 并以真实 rg 进程验证 NUL 文件不命中、纯文本文件正常命中。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { buildRgArgs, runRgSearch, runRgSearchStreaming, type RgStreamEvent } from '../searchRgCore';

/** 建临时工作区（真实路径，避免 Windows 短路径干扰） */
function makeWorkspace(): string {
  return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'rg-binary-'));
}

/** 写二进制文件（自动建父目录，内容按字节写入） */
function writeBytes(root: string, rel: string, content: Buffer): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/** 取命中文件相对路径集合（Windows 路径分隔符归一为 /） */
function hitFiles(matches: Array<{ filePath: string }>, root: string): string[] {
  return Array.from(new Set(matches.map((m) => path.relative(root, m.filePath).replace(/\\/g, '/')))).sort();
}

describe('rg 二进制文件过滤', () => {
  let root = '';

  beforeAll(() => {
    root = makeWorkspace();
    // 单个 NUL 字节常量（构造二进制样本用）
    const nul = Buffer.from([0x00]);
    // 纯文本文件：搜索必须正常命中
    writeBytes(root, 'plain.txt', Buffer.from('needle one\nneedle two\n', 'utf-8'));
    // 起始即 NUL 的二进制文件：rg 必须整体跳过
    writeBytes(root, 'nul_start.bin', Buffer.concat([Buffer.from('needle', 'utf-8'), nul, Buffer.from('needle', 'utf-8'), Buffer.from([0x00, 0x01])]));
    // 命中行文本在前、NUL 在行后的文件：rg 默认同样抑制（一旦开启二进制文本化开关该文件必命中）
    writeBytes(root, 'nul_after_hit.bin', Buffer.concat([Buffer.from('needle before', 'utf-8'), nul, Buffer.from('after', 'utf-8'), Buffer.from([0x00, 0x02])]));
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('参数层不引入二进制文本化开关', () => {
    const args = buildRgArgs({ directory: root, query: 'needle' });
    // 任意开关出现都意味着二进制文件会被当文本搜索
    const hasBinarySwitch = args.some((arg) => arg === '--binary' || arg.startsWith('--text') || arg === '-a' || arg.startsWith('--null-data'));
    expect(hasBinarySwitch).toBe(false);
  });

  it('含 NUL 的文件不出现在聚合搜索结果，文本文件正常命中', async () => {
    const result = await runRgSearch({ directory: root, query: 'needle' });
    expect(result.error).toBeUndefined();
    expect(hitFiles(result.matches, root)).toEqual(['plain.txt']);
  });

  it('流式搜索同样不产出二进制文件命中并正常收尾', async () => {
    const events: RgStreamEvent[] = [];
    const result = await runRgSearchStreaming({ directory: root, query: 'needle' }, (event) => events.push(event));
    expect(result.error).toBeUndefined();
    const binHits = events.filter((event) => event.type === 'match' && event.match.filePath.endsWith('.bin'));
    expect(binHits).toHaveLength(0);
    expect(events.some((event) => event.type === 'done')).toBe(true);
  });
});
