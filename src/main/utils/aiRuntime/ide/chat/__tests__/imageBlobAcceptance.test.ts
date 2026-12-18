/**
 * 图像 / Blob 扩展包验收测试（AG6）：
 * 内容寻址去重、租约续期、provider 预算、格式识别与过期/孤儿清理串成一条链路。
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import sharp from 'sharp';

import {
  blobStoreDirForSessionsRoot,
  BlobRegistry,
} from '../blobRegistryCore';
import { BlobTtlService } from '../blobTtlCore';
import { resolveImageSourceData } from '../blobFetchCore';
import { collectSessionBlobOrphans } from '../blobGcService';
import { sniffImageHeader } from '../imageFormatCore';
import {
  preprocessImageForSend,
  resolvePreprocessTargetBytes,
} from '../imagePreprocessCore';
import { resolveInlineImageByteBudget } from '../../../core/providerImageBudgetCore';

/** 临时根目录 */
let root = '';
let sessionsRoot = '';
let registry: BlobRegistry;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-ag-accept-'));
  sessionsRoot = path.join(root, 'yuna-sessions');
  registry = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(sessionsRoot) });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** 使 blob 超过写保护/保留窗口 */
function ageBlob(file: string, ageMs: number): void {
  const stamp = new Date(Date.now() - ageMs);
  fs.utimesSync(file, stamp, stamp);
}

describe('AG6 图像/Blob 验收', () => {
  it('同内容重复写入去重且租约续期生效', () => {
    const first = registry.putBytes(Buffer.from('same-image-bytes', 'utf8'));
    const second = registry.putBytes(Buffer.from('same-image-bytes', 'utf8'));
    if (!first || !second) {
      throw new Error('blob 写入失败');
    }
    expect(second.hash).toBe(first.hash);
    expect(second.deduped).toBe(true);
    expect(registry.listHashes()).toEqual([first.hash]);

    // info 发送路径命中引用即续期：半个窗口后续期，完整窗口后仍未过期
    const base = Date.now();
    let current = base;
    const service = new BlobTtlService({ registry, ttlMs: 60_000, now: () => current });
    ageBlob(first.path, 120_000);
    current = base + 30_000;
    const resolved = resolveImageSourceData({
      registry,
      data: first.ref,
      mimeType: 'image/png',
    });
    expect(resolved.from).toBe('blob');
    // info 注入时钟续期（与 TTL 判定同基准）
    service.touch(first.hash);
    current = base + 89_000;
    expect(service.expireDue()).toEqual([]);
    current = base + 91_000;
    expect(service.expireDue()).toEqual([first.hash]);
  });

  it('provider 预算收紧发送前目标体积且实际输出不超限', async () => {
    const identity = {
      vendorId: 'factory-droid',
      apiProtocol: 'openai-completions',
      baseUrl: 'https://api.factory.ai/v1',
    };
    expect(resolveInlineImageByteBudget(identity)).toBe(3_500_000);
    expect(resolvePreprocessTargetBytes(undefined, identity)).toBe(1024 * 1024);

    const noisy = await sharp({
      create: { width: 1400, height: 1400, channels: 3, background: { r: 90, g: 120, b: 60 } },
    })
      .png()
      .toBuffer();
    const budget = 400_000;
    const result = await preprocessImageForSend(noisy, { imageTargetBytes: budget });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.buffer.length).toBeLessThanOrEqual(budget);
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(2000);
  }, 30_000);

  it('格式识别按文件头且删除会话后孤儿清理保留活跃引用', async () => {
    // info HEIC 品牌字节不依赖扩展名
    const heic = Buffer.alloc(16);
    heic.writeUInt32BE(16, 0);
    heic.write('ftyp', 4, 'ascii');
    heic.write('heic', 8, 'ascii');
    expect(sniffImageHeader(heic)).toMatchObject({ kind: 'heif', mimeType: 'image/heic' });

    const referenced = registry.putBytes(Buffer.from('referenced', 'utf8'));
    const orphan = registry.putBytes(Buffer.from('orphan', 'utf8'));
    if (!referenced || !orphan) {
      throw new Error('blob 写入失败');
    }
    const sessionFile = path.join(sessionsRoot, 'ws', 't1.jsonl');
    fs.mkdirSync(path.dirname(sessionFile), { recursive: true });
    fs.writeFileSync(sessionFile, `{"image":"${referenced.ref}"}\n`, 'utf8');
    ageBlob(referenced.path, 600_000);
    ageBlob(orphan.path, 600_000);

    const report = await collectSessionBlobOrphans({ sessionsRoot, graceMs: 60_000 });

    expect(report.referenced).toBe(1);
    expect(report.deleted).toBe(1);
    expect(registry.has(referenced.hash)).toBe(true);
    expect(registry.has(orphan.hash)).toBe(false);
  });
});
