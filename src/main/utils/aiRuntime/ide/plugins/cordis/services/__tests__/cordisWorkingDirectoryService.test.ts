/**
 * @jest-environment node
 */
/**
 * cordisWorkingDirectoryService 单元测试：缺省回落 / 会话登记 / 目录校验 /
 * access 瀑布拒绝 / 取消语义。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  CordisWorkingDirectoryError,
  createCordisWorkingDirectoryService,
} from '../cordisWorkingDirectoryService';

/** 临时工作目录 */
let tempDir: string;
/** 第二个临时目录（切换目标） */
let otherDir: string;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-wd-a-'));
  otherDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-wd-b-'));
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.rmSync(otherDir, { recursive: true, force: true });
});

/** 构造假的 cordis 上下文（默认放行） */
function buildCtx(
  handler?: (name: string, ...args: unknown[]) => unknown,
): { waterfall: (name: string, ...args: unknown[]) => unknown } {
  return {
    waterfall: (name, ...args) =>
      handler ? handler(name, ...args) : (args[args.length - 1] as () => unknown)(),
  };
}

describe('createCordisWorkingDirectoryService', () => {
  it('本地执行宿主的 host 契约返回 undefined', () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    expect(service.host({})).toBeUndefined();
    expect(service.host(undefined)).toBeUndefined();
  });

  it('未登记的会话读取部署缺省目录', () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    expect(service.defaultDirectory).toBe(path.resolve(tempDir));
    expect(service.get({})).toBe(path.resolve(tempDir));
  });

  it('无临时解析器时按会话 header.cwd 解析工作目录（pre-step 阶段不回落到应用 cwd）', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    const session = { header: { id: 'thread-x', cwd: otherDir } };
    expect(service.get(session)).toBe(path.resolve(otherDir));
    await expect(service.ensure({ session })).resolves.toBe(path.resolve(otherDir));
    // info 会话登记过的目录优先于 header
    await service.set({ session }, tempDir);
    expect(service.get(session)).toBe(path.resolve(tempDir));
  });

  it('header.cwd 为 folder 身份键时还原真实目录而不是回落应用 cwd', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    const identity = `folder:${otherDir.replace(/\\/g, '/').toLowerCase()}`;
    const session = { header: { id: 'thread-folder', cwd: identity } };
    expect(service.get(session).toLowerCase()).toBe(path.resolve(otherDir).toLowerCase());
    await expect(service.ensure({ session })).resolves.toBe(service.get(session));
  });

  it('header 缺失 cwd 时回落部署缺省目录', () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    expect(service.get({ header: { id: 'thread-y' } })).toBe(path.resolve(tempDir));
  });

  it('set 后 get 读回已提交目录', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    const session = {};
    await expect(service.set({ session }, otherDir)).resolves.toBe(path.resolve(otherDir));
    expect(service.get(session)).toBe(path.resolve(otherDir));
  });

  it('set 显式传入远程宿主时拒绝且不改变目录；null 宿主按本地处理', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    const session = {};
    await expect(
      service.set({ session }, otherDir, undefined, { id: 'ssh:vps', cwd: '/srv/app' }),
    ).rejects.toMatchObject({ code: 'WORKING_DIRECTORY_UNAVAILABLE' });
    expect(service.get(session)).toBe(path.resolve(tempDir));
    await expect(service.set({ session }, otherDir, undefined, null)).resolves.toBe(path.resolve(otherDir));
    expect(service.get(session)).toBe(path.resolve(otherDir));
  });

  it('setHost 本地宿主（null）成功返回，远程宿主与取消信号拒绝', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    await expect(service.setHost({}, null)).resolves.toBeUndefined();
    await expect(service.setHost({}, { id: 'ssh:vps', cwd: '/srv/app' })).rejects.toMatchObject({
      code: 'WORKING_DIRECTORY_UNAVAILABLE',
    });
    const aborted = new AbortController();
    aborted.abort();
    await expect(service.setHost({}, null, aborted.signal)).rejects.toMatchObject({
      code: 'WORKING_DIRECTORY_UNAVAILABLE',
    });
  });

  it('set 空路径报 WORKING_DIRECTORY_INVALID', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    await expect(service.set({}, '   ')).rejects.toMatchObject({
      code: 'WORKING_DIRECTORY_INVALID',
    });
  });

  it('set 不存在的目录报 WORKING_DIRECTORY_NOT_FOUND', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    await expect(service.set({}, path.join(tempDir, 'nope'))).rejects.toMatchObject({
      code: 'WORKING_DIRECTORY_NOT_FOUND',
    });
  });

  it('ensure 返回仍可用的当前目录', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    await expect(service.ensure({})).resolves.toBe(path.resolve(tempDir));
  });

  it('ensure 在目录消失且缺省可用时恢复缺省', async () => {
    // info 探测桩：可切换「已记录目录是否仍存在」，模拟检出目录被移除
    let otherAvailable = true;
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
      isDirectoryAvailable: (target) => {
        const resolved = path.resolve(target);
        if (resolved === path.resolve(otherDir)) {
          return otherAvailable;
        }
        return resolved === path.resolve(tempDir);
      },
    });
    const session = {};
    await service.set({ session }, otherDir);
    expect(service.get(session)).toBe(path.resolve(otherDir));
    // info 目录被移除后：ensure 应回落部署缺省目录
    otherAvailable = false;
    await expect(service.ensure({ session })).resolves.toBe(path.resolve(tempDir));
    expect(service.get(session)).toBe(path.resolve(tempDir));
  });

  it('ensure 在目录与缺省都不可用时抛 WORKING_DIRECTORY_UNAVAILABLE', async () => {
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: path.join(tempDir, 'gone'),
      isDirectoryAvailable: () => false,
    });
    await expect(service.ensure({})).rejects.toMatchObject({
      code: 'WORKING_DIRECTORY_UNAVAILABLE',
    });
  });

  it('access 瀑布拒绝时 ensure 抛 WORKING_DIRECTORY_UNAVAILABLE', async () => {
    const service = createCordisWorkingDirectoryService(
      buildCtx(() => {
        throw new Error('checkout is being removed');
      }),
      { defaultDirectory: tempDir },
    );
    await expect(service.ensure({})).rejects.toMatchObject({
      code: 'WORKING_DIRECTORY_UNAVAILABLE',
    });
  });

  it('access 瀑布改写路径时采用其返回值', async () => {
    const service = createCordisWorkingDirectoryService(
      buildCtx((_name, ...args) => {
        const next = args[args.length - 1] as () => unknown;
        void next();
        return path.resolve(otherDir);
      }),
      { defaultDirectory: tempDir },
    );
    await expect(service.set({}, otherDir)).resolves.toBe(path.resolve(otherDir));
  });

  it('取消信号已中止时 set/ensure 抛不可用', async () => {
    const controller = new AbortController();
    controller.abort();
    const service = createCordisWorkingDirectoryService(buildCtx(), {
      defaultDirectory: tempDir,
    });
    await expect(service.set({}, otherDir, controller.signal)).rejects.toMatchObject({
      code: 'WORKING_DIRECTORY_UNAVAILABLE',
    });
    await expect(service.ensure({}, controller.signal)).rejects.toMatchObject({
      code: 'WORKING_DIRECTORY_UNAVAILABLE',
    });
  });

  it('错误实例带稳定 name', () => {
    const error = new CordisWorkingDirectoryError('boom', 'X');
    expect(error.name).toBe('CordisWorkingDirectoryError');
  });
});
