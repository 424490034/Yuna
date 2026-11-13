import { basename, dirname, join, resolve, sep } from 'node:path';
import type {
  BtStorageMode,
  BtStoragePlan,
  BtStoragePlanFile,
} from '../types/btStorage';
import { parseTorrentDetail } from './btTorrent';

/** 任务文件输入 */
export interface BtTaskFileInput {
  /** 文件完整路径 */
  path: string;
  /** 是否选中 */
  selected?: string | boolean;
}

/** 构建存储计划参数 */
export interface BuildBtStoragePlanParams {
  /** 种子字节 */
  torrent: Buffer;
  /** 任务目录 */
  taskDir: string;
  /** 任务文件列表 */
  taskFiles: BtTaskFileInput[];
  /** 任务状态 */
  status: string;
  /** 已完成长度 */
  completedLength: number;
  /** 总长度 */
  totalLength: number;
  /** 操作模式 */
  mode: BtStorageMode;
  /** 目标目录，move/locate 必填 */
  targetDir?: string;
  /** 目标任务根名称 */
  targetName?: string;
}

/** Windows 保留文件名 */
const RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

/** 判断是否包含控制字符 */
const hasControlChar = (value: string): boolean => {
  // 逐字符检查 ASCII 控制区
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
};

/** Windows 非法字符 */
const ILLEGAL_CHAR = /[<>:"|?*]/;

/** 归一化路径用于比较 */
const normalizePath = (value: string): string => {
  // Windows 路径忽略大小写
  const target = resolve(value);
  return process.platform === 'win32' ? target.toLowerCase() : target;
};

/** 判断路径是否相同 */
const isSamePath = (left: string, right: string): boolean =>
  normalizePath(left) === normalizePath(right);

/** 判断子路径是否位于父路径内 */
const isInside = (parent: string, child: string): boolean => {
  // 相同路径视为包含
  const base = normalizePath(parent);
  const target = normalizePath(child);
  if (base === target) {
    return true;
  }
  return target.startsWith(base.endsWith(sep) ? base : `${base}${sep}`);
};

/** 解析选中状态 */
const parseSelected = (value: string | boolean | undefined): boolean => {
  // 缺省按选中处理
  if (value === undefined) {
    return true;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  return value.trim().toLowerCase() !== 'false';
};

/** 判断任务状态是否允许存储操作 */
export const isBtStorageStatusAllowed = (
  params: Pick<BuildBtStoragePlanParams, 'status' | 'completedLength' | 'totalLength'>,
): boolean => {
  // 总长度为 0 时无法定位任务根
  if (params.totalLength <= 0) {
    return false;
  }
  if (params.status === 'complete' || params.status === 'error') {
    return true;
  }
  // 暂停和做种状态必须已下载完成
  return (
    (params.status === 'paused' || params.status === 'active') &&
    params.completedLength >= params.totalLength
  );
};

/** 校验并规范化任务根名称 */
export const sanitizeBtStorageName = (name: string): string => {
  // 结尾点或空格在规范化前直接拒绝
  if (/[. ]$/.test(name)) {
    throw new Error('任务名称包含非法字符');
  }
  const value = name.trim();
  // 空名称与相对路径组件直接拒绝
  if (!value) {
    throw new Error('任务名称不能为空');
  }
  if (value === '.' || value === '..') {
    throw new Error('任务名称非法');
  }
  // 禁止路径分隔符、NUL 与控制字符
  if (value.includes('/') || value.includes('\\') || hasControlChar(value)) {
    throw new Error('任务名称包含非法字符');
  }
  // 禁止 Windows 非法字符、保留名与结尾点/空格
  if (ILLEGAL_CHAR.test(value) || RESERVED_NAME.test(value) || /[. ]$/.test(value)) {
    throw new Error('任务名称包含非法字符');
  }
  return value;
};

/** 校验源路径与目标路径不重叠 */
export const assertNoStorageOverlap = (
  sourceRoot: string,
  targetRoot: string,
  mode: BtStorageMode,
): void => {
  // 重新校验模式允许源目标一致
  if (mode === 'recheck') {
    return;
  }
  if (mode === 'locate' && isSamePath(sourceRoot, targetRoot)) {
    return;
  }
  // 任一方向包含均视为重叠
  if (isInside(sourceRoot, targetRoot) || isInside(targetRoot, sourceRoot)) {
    throw new Error('源路径与目标路径不能重叠');
  }
};

/** 生成多文件计划条目 */
const buildMultiFiles = (
  detail: ReturnType<typeof parseTorrentDetail>,
  taskFiles: BtTaskFileInput[],
  sourceRoot: string,
  targetRoot: string,
): BtStoragePlanFile[] =>
  detail.files.map((file) => {
    const input = taskFiles[file.index];
    const relativePath = file.pathInsideRoot ?? '';
    return {
      index: file.index,
      relativePath,
      source: input?.path ? resolve(input.path) : join(sourceRoot, relativePath),
      target: join(targetRoot, relativePath),
      length: file.length,
      selected: parseSelected(input?.selected),
      padding: file.padding,
    };
  });

/** 构建存储计划 */
export const buildBtStoragePlan = (
  params: BuildBtStoragePlanParams,
): BtStoragePlan => {
  // 校验状态门控
  if (!isBtStorageStatusAllowed(params)) {
    throw new Error('当前任务状态不支持存储操作');
  }
  if (!params.taskDir) {
    throw new Error('缺少任务目录');
  }
  const detail = parseTorrentDetail(params.torrent);
  const taskDir = resolve(params.taskDir);
  const taskFiles = params.taskFiles ?? [];
  let sourceRoot: string;
  let sourceName: string;
  let files: BtStoragePlanFile[];
  if (detail.multiFile) {
    // 多文件任务优先从首文件路径反推任务根，兼容已重命名任务
    const firstInput = taskFiles[0]?.path
      ? resolve(taskFiles[0].path)
      : '';
    const firstRelative = detail.files[0]?.pathInsideRoot ?? '';
    if (firstInput && firstRelative) {
      let candidate = firstInput;
      const depth = firstRelative.split(sep).length;
      for (let index = 0; index < depth; index += 1) {
        candidate = dirname(candidate);
      }
      sourceRoot = candidate;
    } else {
      sourceRoot = join(taskDir, detail.name);
    }
    sourceName = basename(sourceRoot);
    files = buildMultiFiles(detail, taskFiles, sourceRoot, sourceRoot);
  } else {
    // 单文件任务优先使用任务文件真实路径
    sourceRoot = taskFiles[0]?.path
      ? resolve(taskFiles[0].path)
      : join(taskDir, detail.name);
    sourceName = basename(sourceRoot);
    files = [];
  }
  // 计算目标任务根
  let targetRoot: string;
  let targetName: string;
  if (params.mode === 'recheck') {
    targetRoot = sourceRoot;
    targetName = sourceName;
  } else {
    if (!params.targetDir) {
      throw new Error('缺少目标目录');
    }
    targetName = sanitizeBtStorageName(params.targetName ?? sourceName);
    targetRoot = join(resolve(params.targetDir), targetName);
  }
  if (!detail.multiFile) {
    const input = taskFiles[0];
    files = [
      {
        index: 0,
        relativePath: '',
        source: sourceRoot,
        target: targetRoot,
        length: detail.files[0].length,
        selected: parseSelected(input?.selected),
        padding: detail.files[0].padding,
      },
    ];
  } else {
    // 目标根确定后重新映射多文件目标路径
    files = files.map((file) => ({ ...file, target: join(targetRoot, file.relativePath) }));
  }
  // 所有源文件必须位于任务根内
  files.forEach((file) => {
    if (!isInside(sourceRoot, file.source)) {
      throw new Error('任务文件位于任务根之外');
    }
  });
  // 非重新校验模式必须校验路径重叠
  if (params.mode !== 'recheck') {
    assertNoStorageOverlap(sourceRoot, targetRoot, params.mode);
  }
  return {
    mode: params.mode,
    sourceDir: dirname(sourceRoot),
    targetDir: dirname(targetRoot),
    sourceName,
    targetName,
    sourceRoot,
    targetRoot,
    files,
    taskOptions: {},
    multiFile: detail.multiFile,
  };
};
