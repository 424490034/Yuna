import {
  buildOwnershipRecord,
  cleanupStaleEngineProcess,
  isAria2ProcessName,
  parseEnginePid,
  parseOwnershipRecord,
  type CleanupStaleEngineProcessOptions,
  type ProcessIdentity,
} from '../engineProcess';

/** mock 依赖集合 */
interface MockDeps {
  isRunning: jest.Mock<boolean, [number]>;
  readPid: jest.Mock<string, [string]>;
  unlinkPid: jest.Mock<void, [string]>;
  queryProcess: jest.Mock<ProcessIdentity | null, [number]>;
  kill: jest.Mock<void, [number]>;
}

/** 期望的引擎参数 */
const expected = {
  binaryPath: 'C:\\Program Files\\Yuna\\aria2c.exe',
  args: [
    '--conf-path=C:\\data\\aria2.conf',
    '--save-session=C:\\data\\download.session',
    '--rpc-max-request-size=50M',
  ],
};

/** 默认进程身份 */
const createIdentity = (
  overrides: Partial<ProcessIdentity> = {},
): ProcessIdentity => ({
  name: 'aria2c.exe',
  executablePath: expected.binaryPath,
  commandLine: `${expected.binaryPath} ${expected.args.join(' ')}`,
  ...overrides,
});

/** 创建默认 mock 依赖 */
const createMockDeps = (): MockDeps => ({
  isRunning: jest.fn((_pid: number) => true),
  readPid: jest.fn((_pidPath: string) => '4321'),
  unlinkPid: jest.fn((_pidPath: string) => undefined),
  queryProcess: jest.fn((_pid: number) => createIdentity()),
  kill: jest.fn((_pid: number) => undefined),
});

/** 组装清理入参 */
const buildOptions = (
  deps: MockDeps,
): CleanupStaleEngineProcessOptions => ({
  pidPath: '/tmp/engine.pid',
  expected,
  ...deps,
});

describe('parseEnginePid', () => {
  it('解析正常 PID', () => {
    expect(parseEnginePid('4321')).toBe(4321);
    expect(parseEnginePid('  4321  ')).toBe(4321);
    expect(parseEnginePid('4321\n')).toBe(4321);
  });

  it('非法与空白 PID 返回 null', () => {
    expect(parseEnginePid('')).toBeNull();
    expect(parseEnginePid('   ')).toBeNull();
    expect(parseEnginePid('abc')).toBeNull();
    expect(parseEnginePid('12abc')).toBeNull();
    expect(parseEnginePid('12.5')).toBeNull();
    expect(parseEnginePid('0')).toBeNull();
    expect(parseEnginePid('-1')).toBeNull();
  });
});

describe('isAria2ProcessName', () => {
  it('识别 aria2 可执行文件', () => {
    expect(isAria2ProcessName('aria2c.exe')).toBe(true);
    expect(isAria2ProcessName('ARIA2C')).toBe(true);
    expect(isAria2ProcessName('/usr/bin/Aria2c')).toBe(true);
    expect(isAria2ProcessName('chrome.exe')).toBe(false);
    expect(isAria2ProcessName('aria2c-helper')).toBe(false);
  });
});

describe('parseOwnershipRecord', () => {
  it('兼容旧版纯 PID 文件', () => {
    expect(parseOwnershipRecord('4321')).toEqual({
      pid: 4321,
      record: null,
    });
  });

  it('解析结构化归属记录', () => {
    const record = buildOwnershipRecord({
      pid: 4321,
      binaryPath: expected.binaryPath,
      args: expected.args,
      startedAt: 100,
    });
    expect(parseOwnershipRecord(JSON.stringify(record))).toEqual({
      pid: 4321,
      record,
    });
  });

  it('非法 JSON 返回 null', () => {
    expect(parseOwnershipRecord('{bad json')).toEqual({
      pid: null,
      record: null,
    });
  });
});

describe('cleanupStaleEngineProcess', () => {
  it('非 aria2 进程不终止', () => {
    const deps = createMockDeps();
    deps.queryProcess.mockReturnValue(
      createIdentity({
        name: 'chrome.exe',
        executablePath: 'C:\\Chrome\\chrome.exe',
        commandLine: 'chrome.exe',
      }),
    );

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).not.toHaveBeenCalled();
    expect(result.killed).toBe(false);
    expect(result.skipReason).toBe('not-aria2');
  });

  it('路径与启动参数匹配的残留进程被终止', () => {
    const deps = createMockDeps();

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).toHaveBeenCalledWith(4321);
    expect(deps.unlinkPid).toHaveBeenCalledWith('/tmp/engine.pid');
    expect(result.killed).toBe(true);
    expect(result.pid).toBe(4321);
  });

  it('可执行文件路径不匹配时不终止', () => {
    const deps = createMockDeps();
    deps.queryProcess.mockReturnValue(
      createIdentity({ executablePath: 'D:\\Other\\aria2c.exe' }),
    );

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).not.toHaveBeenCalled();
    expect(result.skipReason).toBe('ownership-unverified');
  });

  it('启动参数匹配不足时不终止', () => {
    const deps = createMockDeps();
    deps.queryProcess.mockReturnValue(
      createIdentity({
        commandLine: `${expected.binaryPath} ${expected.args[0]}`,
      }),
    );

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).not.toHaveBeenCalled();
    expect(result.skipReason).toBe('ownership-unverified');
  });

  it('结构化归属记录可在缺少可执行路径时确认身份', () => {
    const deps = createMockDeps();
    const record = buildOwnershipRecord({
      pid: 4321,
      binaryPath: expected.binaryPath,
      args: expected.args,
    });
    deps.readPid.mockReturnValue(JSON.stringify(record));
    deps.queryProcess.mockReturnValue(
      createIdentity({ executablePath: null }),
    );

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).toHaveBeenCalledWith(4321);
    expect(result.killed).toBe(true);
  });

  it('当前进程不终止', () => {
    const deps = createMockDeps();
    deps.readPid.mockReturnValue(String(process.pid));

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).not.toHaveBeenCalled();
    expect(deps.unlinkPid).toHaveBeenCalledWith('/tmp/engine.pid');
    expect(result.skipReason).toBe('current-process');
  });

  it('进程不存在时不终止并清理 PID 文件', () => {
    const deps = createMockDeps();
    deps.isRunning.mockReturnValue(false);

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).not.toHaveBeenCalled();
    expect(deps.unlinkPid).toHaveBeenCalledWith('/tmp/engine.pid');
    expect(result.skipReason).toBe('not-running');
  });

  it('查询进程身份失败时不终止且清理 PID 文件', () => {
    const deps = createMockDeps();
    deps.queryProcess.mockReturnValue(null);

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).not.toHaveBeenCalled();
    expect(deps.unlinkPid).toHaveBeenCalledWith('/tmp/engine.pid');
    expect(result.skipReason).toBe('name-query-failed');
  });

  it('PID 非法时仍清理 PID 文件', () => {
    const deps = createMockDeps();
    deps.readPid.mockReturnValue('invalid');

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).not.toHaveBeenCalled();
    expect(deps.unlinkPid).toHaveBeenCalledWith('/tmp/engine.pid');
    expect(result.skipReason).toBe('invalid-pid');
  });

  it('读取 PID 失败时仍清理 PID 文件', () => {
    const deps = createMockDeps();
    deps.readPid.mockImplementation(() => {
      throw new Error('read failed');
    });

    const result = cleanupStaleEngineProcess(buildOptions(deps));

    expect(deps.kill).not.toHaveBeenCalled();
    expect(deps.unlinkPid).toHaveBeenCalledWith('/tmp/engine.pid');
    expect(result.skipReason).toBe('read-failed');
  });
});
