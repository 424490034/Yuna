/**
 * cordis resolve hook 测试：宿主兜底解析（最后防线）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildResolveHookSource,
  isCordisResolveHookRegistered,
  registerCordisResolveHook,
  resetCordisResolveHookRegistration,
} from '../cordis/cordisResolveHook';

/** 临时目录 */
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-resolve-hook-'));
  resetCordisResolveHookRegistration();
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('buildResolveHookSource', () => {
  test('生成源码内嵌宿主锚点并只兜底裸 specifier 缺失', () => {
    const anchor = path.join(tmpRoot, 'app-root');
    const source = buildResolveHookSource(anchor);
    expect(source).toContain(JSON.stringify(anchor));
    expect(source).toContain('ERR_MODULE_NOT_FOUND');
    expect(source).toContain('ERR_PACKAGE_PATH_NOT_EXPORTED');
    expect(source).toContain('export async function resolve');
    // info 相对路径与协议地址不兜底
    expect(source).toContain("specifier.startsWith('.')");
    expect(source).toContain('file:');
  });
});

describe('registerCordisResolveHook', () => {
  test('注册产物落盘且进程级幂等', async () => {
    const hookDir = path.join(tmpRoot, 'hooks');
    const registerFn = jest.fn().mockResolvedValue(undefined);
    const anchor = path.join(tmpRoot, 'anchor');
    await registerCordisResolveHook({ anchorDir: anchor, hookDir, registerFn });
    await registerCordisResolveHook({ anchorDir: anchor, hookDir, registerFn });
    expect(registerFn).toHaveBeenCalledTimes(1);
    const files = fs.readdirSync(hookDir);
    expect(files).toContain('resolve-hooks.mjs');
    expect(isCordisResolveHookRegistered()).toBe(true);
  });

  test('注册失败不抛出（物化器为主防线）', async () => {
    const registerFn = jest.fn().mockRejectedValue(new Error('hooks unsupported'));
    await expect(
      registerCordisResolveHook({
        anchorDir: tmpRoot,
        hookDir: path.join(tmpRoot, 'hooks-fail'),
        registerFn,
      }),
    ).resolves.toBeUndefined();
  });
});
