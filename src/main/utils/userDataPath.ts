/**
 * @file userData 目录决策（纯函数）
 * info 本模块不依赖 electron，也不产生文件系统副作用，便于在 app ready 前独立测试。
 * info 优先级：YUNA_DEBUG_USER_DATA > YUNA_PORTABLE_DIR > --portable[=path] > 打包默认目录（安装目录同级 yuna_database） > 开发默认隔离目录。
 */
import path from 'node:path';

/** 调试数据目录环境变量（最高优先级） */
export const DEBUG_USER_DATA_ENV = 'YUNA_DEBUG_USER_DATA';

/** 便携数据目录环境变量 */
export const PORTABLE_DIR_ENV = 'YUNA_PORTABLE_DIR';

/** 便携模式启动参数 */
export const PORTABLE_ARG = '--portable';

/** 打包形态下默认便携数据目录名（可执行文件同级） */
export const PACKAGED_PORTABLE_DIR_NAME = 'data';

/** 打包形态下默认数据目录名（安装目录同级） */
export const PACKAGED_DEFAULT_DIR_NAME = 'yuna_database';

/** 开发形态下默认便携数据目录名（项目根目录） */
export const DEV_PORTABLE_DIR_NAME = 'portable-data';

/** userData 目录来源 */
export type UserDataDirSource =
  | 'debug-env'
  | 'portable-env'
  | 'portable-arg'
  | 'dev-default'
  | 'packaged-default';

/** userData 目录决策输入 */
export interface UserDataPathInput {
  /** 进程环境变量 */
  env: NodeJS.ProcessEnv;
  /** 进程启动参数 */
  argv: readonly string[];
  /** 是否为打包形态 */
  isPackaged: boolean;
  /** 开发形态相对路径基准（通常是项目根目录） */
  cwd: string;
  /** 系统 appData 目录 */
  appData: string;
  /** 可执行文件所在目录 */
  execDir: string;
}

/** 便携启动参数解析结果 */
export interface PortableArgResult {
  /** 是否出现便携参数 */
  requested: boolean;
  /** 显式路径，未提供或为空时为 null */
  value: string | null;
}

/** userData 目录决策结果 */
export interface UserDataDirDecision {
  /** 需要设置的目录；null 表示保持 Electron 默认行为 */
  dir: string | null;
  /** 命中来源 */
  source: UserDataDirSource;
  /** 是否处于便携模式 */
  portable: boolean;
}

/**
 * 归一化可选路径
 * @param value 原始值
 * @returns 去空白后的非空值，否则 null
 */
const normalizeOptional = (value: string | undefined): string | null => {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * 按基准目录解析路径
 * @param base 相对路径基准
 * @param target 目标路径
 * @returns 规范化后的绝对路径
 */
const resolveAgainst = (base: string, target: string): string =>
  path.isAbsolute(target) ? path.normalize(target) : path.resolve(base, target);

/**
 * 解析便携启动参数
 * info 仅支持 --portable 或 --portable=path；--portable 不消费后续参数。
 * @param argv 进程启动参数
 * @returns 是否请求便携模式及显式路径
 */
export const parsePortableArg = (
  argv: readonly string[],
): PortableArgResult => {
  let requested = false;
  let value: string | null = null;
  const prefix = `${PORTABLE_ARG}=`;

  argv.forEach((arg) => {
    if (arg === PORTABLE_ARG) {
      requested = true;
      value = null;
      return;
    }
    if (arg.startsWith(prefix)) {
      requested = true;
      value = normalizeOptional(arg.slice(prefix.length));
    }
  });

  return { requested, value };
};

/**
 * 计算默认便携数据目录
 * @param input 决策输入
 * @returns 打包形态为可执行文件同级 data，开发形态为项目根 portable-data
 */
export const resolveDefaultPortableDir = (
  input: Pick<UserDataPathInput, 'isPackaged' | 'cwd' | 'execDir'>,
): string =>
  input.isPackaged
    ? path.join(input.execDir, PACKAGED_PORTABLE_DIR_NAME)
    : path.resolve(input.cwd, DEV_PORTABLE_DIR_NAME);

/**
 * 计算打包形态默认数据目录
 * info 位于可执行文件所在目录（安装目录）的同级，避免用户目录不可写时应用无法启动
 * @param input 决策输入（可执行文件目录）
 * @returns 安装目录同级的 yuna_database 目录
 */
export const resolveDefaultPackagedDir = (
  input: Pick<UserDataPathInput, 'execDir'>,
): string => path.join(path.dirname(input.execDir), PACKAGED_DEFAULT_DIR_NAME);

/**
 * 判断是否由便携或调试配置显式接管 userData
 * info 下载中心配置默认落在数据目录，显式接管时需要跟随 userData 才能保持可携带
 * @param decision 目录决策
 * @returns 是否显式接管
 */
export const isExplicitUserDataOverride = (
  decision: UserDataDirDecision,
): boolean =>
  decision.source === 'debug-env' ||
  decision.source === 'portable-env' ||
  decision.source === 'portable-arg';

/**
 * 解析 userData 目录决策
 * @param input 决策输入
 * @returns 目录、来源与便携标记
 */
export const resolveUserDataDir = (
  input: UserDataPathInput,
): UserDataDirDecision => {
  // info 调试变量始终最高优先，相对路径沿用既有规则基于 cwd 解析
  const debugDir = normalizeOptional(input.env[DEBUG_USER_DATA_ENV]);
  if (debugDir) {
    return {
      dir: resolveAgainst(input.cwd, debugDir),
      source: 'debug-env',
      portable: false,
    };
  }

  // info 便携模式下相对路径基于可执行文件目录（打包）或项目根（开发）
  const portableBase = input.isPackaged ? input.execDir : input.cwd;
  const portableEnvDir = normalizeOptional(input.env[PORTABLE_DIR_ENV]);
  if (portableEnvDir) {
    return {
      dir: resolveAgainst(portableBase, portableEnvDir),
      source: 'portable-env',
      portable: true,
    };
  }

  const portableArg = parsePortableArg(input.argv);
  if (portableArg.requested) {
    return {
      dir: portableArg.value
        ? resolveAgainst(portableBase, portableArg.value)
        : resolveDefaultPortableDir(input),
      source: 'portable-arg',
      portable: true,
    };
  }

  // info 普通开发会话继续重定向到独立目录，避免污染生产数据
  if (!input.isPackaged) {
    return {
      dir: path.join(input.appData, 'Yuna-dev'),
      source: 'dev-default',
      portable: false,
    };
  }

  // info 打包形态且未启用便携模式时默认使用安装目录同级的 yuna_database
  // info 创建失败时由引导层回退 Electron 默认 userData（%APPDATA%\Yuna）
  return {
    dir: resolveDefaultPackagedDir(input),
    source: 'packaged-default',
    portable: false,
  };
};
