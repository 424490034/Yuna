/**
 * speculativeReadHost 单元测试：授权白名单、快照证据（摘要/稳定性/大小门/符号链接门）、
 * 摘要复核、提交补登 seen。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hasSeenCurrentVersion } from '../ideReadFileCache';
import {
  SPECULATIVE_READ_SNAPSHOT_MAX_BYTES,
  createSpeculativeReadHost,
} from '../speculativeReadHost';
import type { SpeculativeCandidateContext } from '../speculativeExecutionCore';

/** 组装候选上下文（单资源读） */
function createContext(targetPath: string): SpeculativeCandidateContext {
  return {
    toolName: 'read_file',
    args: { relPath: targetPath },
    operations: [{ path: targetPath, access: 'read' }],
    effect: { kind: 'local_read', resources: [{ path: targetPath, access: 'read' }] },
  };
}

/** 计算 sha256（十六进制） */
function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

describe('speculativeReadHost', () => {
  let root = '';
  let host = createSpeculativeReadHost({ workspaceRoot: '' });

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'spec-read-host-'));
    host = createSpeculativeReadHost({ workspaceRoot: root });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('authorize：根内放行、根外拒绝、额外只读根放行', async () => {
    const inside = path.join(root, 'a.ts');
    const outside = path.join(os.tmpdir(), 'spec-read-outside.ts');
    expect(await host.authorize(createContext(inside))).toBe(true);
    expect(await host.authorize(createContext(outside))).toBe(false);
    const hostWithExtra = createSpeculativeReadHost({
      workspaceRoot: root,
      extraReadableRoots: [path.join(os.tmpdir(), 'spec-read-extra')],
    });
    expect(
      await hostWithExtra.authorize(
        createContext(path.join(os.tmpdir(), 'spec-read-extra', 'b.ts')),
      ),
    ).toBe(true);
  });

  it('captureEvidence：返回一致摘要与 stat 指纹', async () => {
    const target = path.join(root, 'a.ts');
    await fs.writeFile(target, 'hello world');
    const stat = await fs.stat(target);
    const evidence = await host.captureEvidence?.(createContext(target), new AbortController().signal);
    expect(evidence).toBeDefined();
    expect(evidence?.snapshotDigest).toBe(sha256Hex('hello world'));
    expect(evidence?.mtimeMs).toBe(stat.mtimeMs);
    expect(evidence?.size).toBe(stat.size);
    expect(evidence?.resource).toBe(await fs.realpath(target));
  });

  it('captureEvidence：不存在/目录/超大小上限拒绝', async () => {
    const signal = new AbortController().signal;
    expect(
      await host.captureEvidence?.(createContext(path.join(root, 'missing.ts')), signal),
    ).toBeUndefined();
    await fs.mkdir(path.join(root, 'sub'));
    expect(
      await host.captureEvidence?.(createContext(path.join(root, 'sub')), signal),
    ).toBeUndefined();
    const big = path.join(root, 'big.ts');
    await fs.writeFile(big, Buffer.alloc(SPECULATIVE_READ_SNAPSHOT_MAX_BYTES + 1));
    expect(await host.captureEvidence?.(createContext(big), signal)).toBeUndefined();
  });

  it('captureEvidence：符号链接拒绝（平台不支持创建时跳过）', async () => {
    const target = path.join(root, 'real.ts');
    const link = path.join(root, 'link.ts');
    await fs.writeFile(target, 'linked');
    try {
      await fs.symlink(target, link, 'file');
    } catch {
      return;
    }
    const evidence = await host.captureEvidence?.(
      createContext(link),
      new AbortController().signal,
    );
    expect(evidence).toBeUndefined();
  });

  it('validate：内容未变通过、修改后拒绝', async () => {
    const target = path.join(root, 'a.ts');
    await fs.writeFile(target, 'v1');
    const signal = new AbortController().signal;
    const evidence = await host.captureEvidence?.(createContext(target), signal);
    const context = createContext(target);
    expect(await host.validate?.(context, evidence)).toBe(true);
    await fs.writeFile(target, 'v2-changed');
    expect(await host.validate?.(context, evidence)).toBe(false);
    expect(await host.validate?.(context, undefined)).toBe(false);
  });

  it('commit：补登 seen（提交前未读、提交后当前版本已读）', async () => {
    const target = path.join(root, 'a.ts');
    await fs.writeFile(target, 'seen-content');
    const stat = await fs.stat(target);
    expect(hasSeenCurrentVersion(target, stat)).toBe(false);
    const signal = new AbortController().signal;
    const evidence = await host.captureEvidence?.(createContext(target), signal);
    expect(evidence).toBeDefined();
    if (evidence) {
      host.commit?.(createContext(target), evidence);
      expect(hasSeenCurrentVersion(target, { mtimeMs: evidence.mtimeMs, size: evidence.size })).toBe(
        true,
      );
      expect(hasSeenCurrentVersion(evidence.resource, stat)).toBe(true);
    }
  });
});
