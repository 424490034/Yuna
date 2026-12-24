// info 调试适配器清单 API hook（nodeServer POST 通道，只读探测）
// info 响应形状与主进程 dapAdapterQuery 保持一致，仅覆盖设置页展示所需字段
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 安装方式类型 */
export type DapAdapterInstallKind = 'package' | 'toolchain' | 'download' | 'unknown';

/** 结构化安装元数据 */
export interface DapAdapterInstall {
  /** 安装方式 */
  kind: DapAdapterInstallKind;
  /** 可复制的安装命令（package 方式） */
  command?: string;
  /** 可打开的获取地址（download / toolchain 方式） */
  url?: string;
  /** 补充说明 */
  note?: string;
}

/** 适配器条目 */
export interface DapAdapterItem {
  /** 适配器标识 */
  id: string;
  /** 可执行命令 */
  command: string;
  /** 解析到的命令路径 */
  commandPath: string | null;
  /** 是否可用 */
  available: boolean;
  /** 支持语言 */
  languages: readonly string[];
  /** 适用扩展名 */
  fileTypes: readonly string[];
  /** 连接模式 */
  transport?: string;
  /** 是否接受目录作为启动目标 */
  acceptsDirectoryProgram?: boolean;
  /** 结构化安装方式 */
  install: DapAdapterInstall;
  /** 人类可读安装提示 */
  installHint: string;
}

/** 适配器清单响应 */
export interface DapAdaptersResp {
  /** 是否成功 */
  ok?: boolean;
  /** 全部内置适配器 */
  adapters?: DapAdapterItem[];
  /** 可用适配器标识 */
  availableIds?: string[];
  /** 按工作目录推断的推荐适配器 */
  recommendedId?: string;
}

/** 请求体 */
export interface DapAdaptersBody {
  /** 工作目录（可选，仅用于推荐推断） */
  cwd?: string;
}

/**
 * 拉取调试适配器清单（挂载即探测，可手动重新检测）。
 * @param cwd 可选工作目录，仅用于主进程按根标记推断推荐适配器
 * @returns useRequest 结果
 */
export const useDapAdapters = (cwd?: string) =>
  useRequest<DapAdaptersResp, DapAdaptersBody>(
    { url: NodeIPCServerUrl.IdeDapAdapters, method: 'post', data: cwd ? { cwd } : {} },
    { manual: false },
  );
