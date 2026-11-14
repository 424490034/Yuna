/**
 * git:clone 后端通道测试。
 *
 * 覆盖：URL 校验（协议/scp 形态/空白/穿越）、目标目录校验（不存在或空目录、
 * 非空目录拒绝）、成功路径 argv 与 cwd、失败错误映射与 rootKey 日志透传。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, type ExecFileException } from 'node:child_process';
import { clone } from '../gitRpcClone';
import type { IdeGitRpcResp } from '../gitRpc';
import type { GitActionContext } from '../gitActionKit';

jest.mock('node:child_process', () => ({
  execFile: jest.fn(
    (
      _file: string,
      _args: readonly string[] | null | undefined,
      options: unknown,
      callback: (error: ExecFileException | null, stdout?: string, stderr?: string) => void,
    ) => {
      void options;
      callback(null, '', '');
    },
  ),
}));

const execFileMock = execFile as jest.MockedFunction<typeof execFile>;

/** 仓库根上下文（clone 自身不依赖已有仓库，仅作日志归属） */
const baseCtx: GitActionContext = {
  cwd: path.join(os.tmpdir(), 'git-clone-ctx'),
  topLevel: path.join(os.tmpdir(), 'git-clone-ctx'),
  rootKey: 'main',
};

/** 取第 index 次 execFile 调用 */
function callAt(index: number): { file: string; args: readonly string[]; options: unknown } {
  const call = execFileMock.mock.calls[index];
  if (!call || !call[1]) {
    throw new Error(`missing execFile call: ${index}`);
  }
  return { file: call[0], args: call[1], options: call[2] };
}

beforeEach(() => {
  execFileMock.mockClear();
});

/** 逐项断言克隆入参校验失败且不执行 git */
async function expectInvalid(args: Record<string, unknown>, error: string): Promise<void> {
  const resp = await clone(baseCtx, [args] as unknown[]);
  expect(resp).toMatchObject({ ok: false, error });
  expect(execFileMock).not.toHaveBeenCalled();
}

describe('git:clone URL 校验', () => {
  it('空白 URL 返回 invalid-url 且不执行 git', async () => {
    await expectInvalid({ url: '  ', path: path.join(os.tmpdir(), 'some-dir') }, 'invalid-url');
  });

  it('无协议且非 scp 形态的 URL 返回 invalid-url', async () => {
    await expectInvalid({ url: 'example.com/repo.git', path: 'D:/tmp/target' }, 'invalid-url');
  });

  it('含路径穿越的 URL 返回 invalid-url', async () => {
    await expectInvalid({ url: 'https://example.com/../repo.git', path: 'D:/tmp/target' }, 'invalid-url');
  });

  it('scp 形态 user@host:path 视为合法', async () => {
    const target = path.join(os.tmpdir(), `git-clone-ok-${Date.now()}`);
    const resp = await clone(baseCtx, [{ url: 'git@example.com:team/repo.git', path: target }] as unknown[]);
    expect(resp).toMatchObject({ ok: true, path: target });
    expect(callAt(0).args).toEqual(['clone', 'git@example.com:team/repo.git', target]);
  });
});

describe('git:clone 目标目录校验', () => {
  it('已存在的非空目录返回 target-exists 且不执行 git', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'git-clone-nonempty-'));
    try {
      await fs.writeFile(path.join(dir, 'a.txt'), 'x', 'utf8');
      const resp = await clone(baseCtx, [{ url: 'https://example.com/repo.git', path: dir }] as unknown[]);
      expect(resp).toMatchObject({ ok: false, error: 'target-exists' });
      expect(execFileMock).not.toHaveBeenCalled();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('已存在的空目录允许克隆', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'git-clone-empty-'));
    try {
      const resp = await clone(baseCtx, [{ url: 'https://example.com/repo.git', path: dir }] as unknown[]);
      expect(resp).toMatchObject({ ok: true, path: dir });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('相对路径目标返回 invalid-path 且不执行 git', async () => {
    await expectInvalid({ url: 'https://example.com/repo.git', path: 'relative/dir' }, 'invalid-path');
  });

  it('空路径返回 invalid-path', async () => {
    await expectInvalid({ url: 'https://example.com/repo.git', path: '' }, 'invalid-path');
  });
});

describe('git:clone 执行与错误映射', () => {
  it('克隆成功：argv 为 clone <url> <path> 且返回 { ok: true, path }', async () => {
    const target = path.join(os.tmpdir(), `git-clone-new-${Date.now()}`);
    const resp = await clone(baseCtx, [{ url: 'https://example.com/repo.git', path: target }] as unknown[]);
    expect(resp).toMatchObject({ ok: true, path: target });
    expect(callAt(0).file).toBe('git');
    expect(callAt(0).args).toEqual(['clone', 'https://example.com/repo.git', target]);
    expect(callAt(0).options).toMatchObject({ windowsHide: true });
  });

  it('克隆失败：返回 clone-failed 与 stderr 首行', async () => {
    // info node 的 execFile 回调形参含 null/undefined 联合，mock 实现按可空签名注入
    const impl = (
      _file: string,
      _args: readonly string[] | null | undefined,
      options: unknown,
      callback: (error: ExecFileException | null, stdout?: string, stderr?: string) => void,
    ): void => {
      void options;
      callback(new Error('Command failed'), '', 'fatal: repository not found\r\nhint: retry');
    };
    (execFileMock.mockImplementationOnce as unknown as (fn: typeof impl) => void)(impl);
    const target = path.join(os.tmpdir(), `git-clone-fail-${Date.now()}`);
    const resp = await clone(baseCtx, [{ url: 'https://example.com/repo.git', path: target }] as unknown[]);
    expect(resp.ok).toBe(false);
    expect(resp.error).toBe('clone-failed');
    expect(resp.message).toBe('fatal: repository not found');
  });

  it('rootKey 透传日志选项', async () => {
    const target = path.join(os.tmpdir(), `git-clone-key-${Date.now()}`);
    await clone(baseCtx, [{ url: 'https://example.com/repo.git', path: target, rootKey: 'ref-1' }] as unknown[]);
    expect(callAt(0).options).toMatchObject({ rootKey: 'ref-1' });
  });});

describe('git:clone 契约形状', () => {
  it('成功响应仅含 ok 与 path（无多余字段）', async () => {
    const target = path.join(os.tmpdir(), `git-clone-shape-${Date.now()}`);
    const resp: IdeGitRpcResp = await clone(baseCtx, [{ url: 'https://example.com/repo.git', path: target }] as unknown[]);
    expect(Object.keys(resp).sort()).toEqual(['ok', 'path']);
  });
});
