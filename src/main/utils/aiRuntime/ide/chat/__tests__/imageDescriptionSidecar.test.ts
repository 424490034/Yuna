/**
 * 图片描述 sidecar 单测：命中/未命中、并发单飞、内容寻址复用与失败降级。
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildImageContentAddressKey } from '../imageContentAddressCore';
import { ImageDescriptionSidecar } from '../imageDescriptionSidecarService';
import type {
  ImageDescriptionRequest,
  ImageDescribeFn,
} from '../imageDescriptionSidecarTypes';

/** 临时 sidecar 根目录集合（用例结束统一清理） */
const roots: string[] = [];

/** 创建临时 sidecar 根目录 */
async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'yuna-img-desc-'));
  roots.push(root);
  return root;
}

/** 构造描述请求（同一字节可换不同路径） */
function requestOf(filePath: string, content = 'same-image-bytes'): ImageDescriptionRequest {
  return {
    filePath,
    bytes: Buffer.from(content, 'utf8'),
    mimeType: 'image/png',
    width: 12,
    height: 8,
  };
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('buildImageContentAddressKey', () => {
  it('同内容同格式尺寸得到稳定键，且不含路径', () => {
    const keyA = buildImageContentAddressKey({
      sha256: 'a'.repeat(64),
      mimeType: 'image/jpeg',
      width: 10,
      height: 20,
    });
    const keyB = buildImageContentAddressKey({
      sha256: 'a'.repeat(64),
      mimeType: 'image/jpeg',
      width: 10,
      height: 20,
    });
    expect(keyA).toBe(keyB);
    expect(keyA).toBe(`${'a'.repeat(64)}-jpeg-10x20`);
    expect(keyA).not.toContain('/');
    expect(keyA).not.toContain('\\');
  });

  it('非法哈希被拒绝，防止键注入路径', () => {
    expect(() =>
      buildImageContentAddressKey({
        sha256: '../escape',
        mimeType: 'image/png',
        width: 1,
        height: 1,
      }),
    ).toThrow();
  });
});

describe('ImageDescriptionSidecar', () => {
  it('未命中生成后命中缓存（内存与磁盘）', async () => {
    const root = await makeRoot();
    let calls = 0;
    const describeImage: ImageDescribeFn = async () => {
      calls += 1;
      return '一只猫';
    };
    const sidecar = new ImageDescriptionSidecar({ describe: describeImage, rootDir: root });
    const first = await sidecar.describeFor(requestOf('/a.png'));
    const second = await sidecar.describeFor(requestOf('/a.png'));
    expect(first.outcome).toBe('described');
    expect(first.reused).toBe(false);
    expect(second.reused).toBe(true);
    expect(second.text).toBe('一只猫');
    expect(calls).toBe(1);
  });

  it('跨路径同内容复用同一描述', async () => {
    const root = await makeRoot();
    let calls = 0;
    const describeImage: ImageDescribeFn = async () => {
      calls += 1;
      return '同一内容';
    };
    const sidecar = new ImageDescriptionSidecar({ describe: describeImage, rootDir: root });
    await sidecar.describeFor(requestOf('/first/a.png'));
    const second = await sidecar.describeFor(requestOf('/second/b.png'));
    expect(second.text).toBe('同一内容');
    expect(second.reused).toBe(true);
    expect(calls).toBe(1);
  });

  it('同键并发请求单飞，只调用一次生成器', async () => {
    const root = await makeRoot();
    let calls = 0;
    let release: ((value: string) => void) | undefined;
    const gate = new Promise<string>((resolve) => {
      release = resolve;
    });
    const describeImage: ImageDescribeFn = async () => {
      calls += 1;
      return gate;
    };
    const sidecar = new ImageDescriptionSidecar({ describe: describeImage, rootDir: root });
    const first = sidecar.describeFor(requestOf('/a.png'));
    const second = sidecar.describeFor(requestOf('/a.png'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    release?.('并发描述');
    const [left, right] = await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(left.text).toBe('并发描述');
    expect(right.text).toBe('并发描述');
  });

  it('生成失败降级为不可用且冷却期内不重复请求', async () => {
    const root = await makeRoot();
    let calls = 0;
    const describeImage: ImageDescribeFn = async () => {
      calls += 1;
      throw new Error('vision unavailable');
    };
    const sidecar = new ImageDescriptionSidecar({ describe: describeImage, rootDir: root });
    const first = await sidecar.describeFor(requestOf('/a.png'));
    const second = await sidecar.describeFor(requestOf('/a.png'));
    expect(first.outcome).toBe('unavailable');
    expect(first.text).toBeNull();
    expect(second.outcome).toBe('unavailable');
    expect(calls).toBe(1);
  });

  it('磁盘 sidecar 可跨实例复读，避免重复付费', async () => {
    const root = await makeRoot();
    let firstCalls = 0;
    let secondCalls = 0;
    const first = new ImageDescriptionSidecar({
      describe: async () => {
        firstCalls += 1;
        return '持久描述';
      },
      rootDir: root,
    });
    await first.describeFor(requestOf('/a.png'));
    const second = new ImageDescriptionSidecar({
      describe: async () => {
        secondCalls += 1;
        return '不应生成';
      },
      rootDir: root,
    });
    const reused = await second.describeFor(requestOf('/other.png'));
    expect(reused.text).toBe('持久描述');
    expect(reused.reused).toBe(true);
    expect(firstCalls).toBe(1);
    expect(secondCalls).toBe(0);
  });
});
