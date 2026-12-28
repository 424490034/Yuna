import path from 'node:path';
import {
  DEV_PORTABLE_DIR_NAME,
  PACKAGED_DEFAULT_DIR_NAME,
  PACKAGED_PORTABLE_DIR_NAME,
  isExplicitUserDataOverride,
  parsePortableArg,
  resolveDefaultPackagedDir,
  resolveDefaultPortableDir,
  resolveUserDataDir,
  type UserDataPathInput,
} from '../userDataPath';

/** 测试用开发工作目录 */
const testCwd = path.resolve(process.cwd(), '__fixtures__', 'project');

/** 测试用 appData 目录 */
const testAppData = path.resolve(process.cwd(), '__fixtures__', 'appdata');

/** 测试用可执行文件目录 */
const testExecDir = path.resolve(process.cwd(), '__fixtures__', 'apps', 'Yuna');

/** 测试用绝对路径 */
const absoluteDir = path.resolve(process.cwd(), '__fixtures__', 'absolute-data');

/**
 * 构造决策输入
 * @param overrides 需要覆盖的字段
 * @returns 完整的决策输入
 */
const createInput = (
  overrides: Partial<UserDataPathInput> = {},
): UserDataPathInput => ({
  env: {},
  argv: [],
  isPackaged: false,
  cwd: testCwd,
  appData: testAppData,
  execDir: testExecDir,
  ...overrides,
});

describe('parsePortableArg', () => {
  it('未出现便携参数时返回未请求', () => {
    expect(parsePortableArg(['--foo', '--portable-mode'])).toEqual({
      requested: false,
      value: null,
    });
  });

  it('无值参数返回请求且路径为空', () => {
    expect(parsePortableArg(['--portable'])).toEqual({
      requested: true,
      value: null,
    });
  });

  it('等号参数返回显式路径', () => {
    expect(parsePortableArg(['--portable=custom-data'])).toEqual({
      requested: true,
      value: 'custom-data',
    });
  });

  it('等号参数空值与非等号参数均视为未指定路径', () => {
    expect(parsePortableArg(['--portable='])).toEqual({
      requested: true,
      value: null,
    });
    expect(parsePortableArg(['--portable', 'custom-data'])).toEqual({
      requested: true,
      value: null,
    });
  });

  it('重复出现时以最后一个参数为准', () => {
    expect(parsePortableArg(['--portable=first', '--portable'])).toEqual({
      requested: true,
      value: null,
    });
    expect(parsePortableArg(['--portable', '--portable=last'])).toEqual({
      requested: true,
      value: 'last',
    });
  });
});

describe('resolveUserDataDir', () => {
  it('调试环境变量优先级最高，相对路径基于 cwd', () => {
    const decision = resolveUserDataDir(
      createInput({
        env: {
          YUNA_DEBUG_USER_DATA: 'cache/debug-data',
          YUNA_PORTABLE_DIR: 'portable-data',
        },
        argv: ['--portable=arg-data'],
      }),
    );

    expect(decision).toEqual({
      dir: path.resolve(testCwd, 'cache/debug-data'),
      source: 'debug-env',
      portable: false,
    });
  });

  it('调试环境变量为绝对路径时保持原路径', () => {
    const decision = resolveUserDataDir(
      createInput({ env: { YUNA_DEBUG_USER_DATA: absoluteDir } }),
    );

    expect(decision.dir).toBe(path.normalize(absoluteDir));
    expect(decision.source).toBe('debug-env');
  });

  it('便携环境变量优先于启动参数，相对路径基于 cwd', () => {
    const decision = resolveUserDataDir(
      createInput({
        env: { YUNA_PORTABLE_DIR: 'env-data' },
        argv: ['--portable=arg-data'],
      }),
    );

    expect(decision).toEqual({
      dir: path.resolve(testCwd, 'env-data'),
      source: 'portable-env',
      portable: true,
    });
  });

  it('打包形态下便携环境变量相对路径基于可执行文件目录', () => {
    const decision = resolveUserDataDir(
      createInput({
        isPackaged: true,
        env: { YUNA_PORTABLE_DIR: 'env-data' },
      }),
    );

    expect(decision.dir).toBe(path.resolve(testExecDir, 'env-data'));
  });

  it('打包形态下便携环境变量绝对路径保持原路径', () => {
    const decision = resolveUserDataDir(
      createInput({
        isPackaged: true,
        env: { YUNA_PORTABLE_DIR: absoluteDir },
      }),
    );

    expect(decision.dir).toBe(path.normalize(absoluteDir));
    expect(decision.source).toBe('portable-env');
  });

  it('调试环境变量为空或空白时回退到便携配置', () => {
    const emptyDebugDecision = resolveUserDataDir(
      createInput({
        env: {
          YUNA_DEBUG_USER_DATA: '',
          YUNA_PORTABLE_DIR: 'env-data',
        },
      }),
    );
    expect(emptyDebugDecision.dir).toBe(path.resolve(testCwd, 'env-data'));
    expect(emptyDebugDecision.source).toBe('portable-env');

    const blankDebugDecision = resolveUserDataDir(
      createInput({
        env: { YUNA_DEBUG_USER_DATA: '   ' },
        argv: ['--portable'],
      }),
    );
    expect(blankDebugDecision.source).toBe('portable-arg');
  });

  it('便携环境变量为空或空白时回退到启动参数', () => {
    const emptyEnvDecision = resolveUserDataDir(
      createInput({
        env: { YUNA_PORTABLE_DIR: '' },
        argv: ['--portable=arg-data'],
      }),
    );
    expect(emptyEnvDecision.dir).toBe(path.resolve(testCwd, 'arg-data'));

    const blankEnvDecision = resolveUserDataDir(
      createInput({
        env: { YUNA_PORTABLE_DIR: '   ' },
        argv: ['--portable=arg-data'],
      }),
    );
    expect(blankEnvDecision.source).toBe('portable-arg');
  });

  it('启动参数绝对路径在开发形态下保持原路径', () => {
    const decision = resolveUserDataDir(
      createInput({ argv: [`--portable=${absoluteDir}`] }),
    );

    expect(decision.dir).toBe(path.normalize(absoluteDir));
    expect(decision.portable).toBe(true);
  });

  it('启动参数相对路径在打包形态下基于可执行文件目录', () => {
    const decision = resolveUserDataDir(
      createInput({
        isPackaged: true,
        argv: ['--portable=arg-data'],
      }),
    );

    expect(decision.dir).toBe(path.resolve(testExecDir, 'arg-data'));
  });

  it('仅传入 --portable 时打包形态使用可执行文件同级 data', () => {
    const decision = resolveUserDataDir(
      createInput({ isPackaged: true, argv: ['--portable'] }),
    );

    expect(decision).toEqual({
      dir: path.join(testExecDir, PACKAGED_PORTABLE_DIR_NAME),
      source: 'portable-arg',
      portable: true,
    });
  });

  it('仅传入 --portable 时开发形态使用项目根 portable-data', () => {
    const decision = resolveUserDataDir(createInput({ argv: ['--portable'] }));

    expect(decision.dir).toBe(path.resolve(testCwd, DEV_PORTABLE_DIR_NAME));
    expect(decision.source).toBe('portable-arg');
  });

  it('--portable= 空值时按未指定路径处理', () => {
    const decision = resolveUserDataDir(
      createInput({ isPackaged: true, argv: ['--portable='] }),
    );

    expect(decision.dir).toBe(
      path.join(testExecDir, PACKAGED_PORTABLE_DIR_NAME),
    );
  });

  it('未启用便携的打包形态默认使用安装目录同级的 yuna_database', () => {
    const decision = resolveUserDataDir(createInput({ isPackaged: true }));

    expect(decision).toEqual({
      dir: path.join(path.dirname(testExecDir), PACKAGED_DEFAULT_DIR_NAME),
      source: 'packaged-default',
      portable: false,
    });
  });

  it('未启用便携的开发形态重定向到 appData 下的独立目录', () => {
    const decision = resolveUserDataDir(createInput());

    expect(decision).toEqual({
      dir: path.join(testAppData, 'Yuna-dev'),
      source: 'dev-default',
      portable: false,
    });
  });
});

describe('isExplicitUserDataOverride', () => {
  it('调试与便携配置视为显式接管', () => {
    const debug = resolveUserDataDir(
      createInput({ env: { YUNA_DEBUG_USER_DATA: 'debug-data' } }),
    );
    const portableEnv = resolveUserDataDir(
      createInput({ env: { YUNA_PORTABLE_DIR: 'portable-data' } }),
    );
    const portableArg = resolveUserDataDir(
      createInput({ argv: ['--portable'] }),
    );

    expect(isExplicitUserDataOverride(debug)).toBe(true);
    expect(isExplicitUserDataOverride(portableEnv)).toBe(true);
    expect(isExplicitUserDataOverride(portableArg)).toBe(true);
  });

  it('开发默认与打包默认目录不视为显式接管', () => {
    const devDefault = resolveUserDataDir(createInput());
    const packagedDefault = resolveUserDataDir(
      createInput({ isPackaged: true }),
    );

    expect(isExplicitUserDataOverride(devDefault)).toBe(false);
    expect(isExplicitUserDataOverride(packagedDefault)).toBe(false);
  });
});

describe('resolveDefaultPortableDir', () => {
  it('打包形态返回可执行文件同级 data', () => {
    expect(
      resolveDefaultPortableDir({
        isPackaged: true,
        cwd: testCwd,
        execDir: testExecDir,
      }),
    ).toBe(path.join(testExecDir, PACKAGED_PORTABLE_DIR_NAME));
  });

  it('开发形态返回项目根 portable-data', () => {
    expect(
      resolveDefaultPortableDir({
        isPackaged: false,
        cwd: testCwd,
        execDir: testExecDir,
      }),
    ).toBe(path.resolve(testCwd, DEV_PORTABLE_DIR_NAME));
  });
});

describe('resolveDefaultPackagedDir', () => {
  it('返回安装目录同级的 yuna_database', () => {
    expect(resolveDefaultPackagedDir({ execDir: testExecDir })).toBe(
      path.join(path.dirname(testExecDir), PACKAGED_DEFAULT_DIR_NAME),
    );
  });
});
