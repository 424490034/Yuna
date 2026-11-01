// info IDE 调试适配器查询路由（只读清单）：内置适配器 + 本机可用性 + 结构化安装方式 + 项目推荐
// info 仅读取 dapAdapters 既有公开能力，不直连调试会话表；cwd 只做只读推断，非法值直接忽略

import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { LogicFuncProps } from '../../router';
import {
  listAvailableDapAdapters,
  type DapAdapterAvailability,
} from '../../../aiRuntime/ide/dap/dapAdapters';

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
  /** 补充说明（平台差异等） */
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
  /** 人类可读的一行安装提示（由 install 派生） */
  installHint: string;
}

/** 适配器清单响应 */
export interface DapAdaptersResp {
  /** 是否成功 */
  ok: true;
  /** 全部内置适配器 */
  adapters: DapAdapterItem[];
  /** 可用适配器标识 */
  availableIds: string[];
  /** 按 cwd 顶层根标记推断的推荐适配器（无命中时省略） */
  recommendedId?: string;
}

/** 请求体（cwd 可选，非绝对路径或非目录时忽略） */
export interface DapAdaptersReq {
  /** 工作目录 */
  cwd?: string;
}

/** 未知安装方式兜底 */
const UNKNOWN_INSTALL: DapAdapterInstall = { kind: 'unknown' };

/** 各适配器的结构化安装元数据（自写文案，按适配器给出安装命令或获取途径） */
const ADAPTER_INSTALL_METADATA: Record<string, DapAdapterInstall> = {
  debugpy: { kind: 'package', command: 'pip install debugpy' },
  dlv: { kind: 'package', command: 'go install github.com/go-delve/delve/cmd/dlv@latest' },
  'lldb-dap': { kind: 'toolchain', url: 'https://llvm.org/', note: '随 LLVM 工具链提供，安装后确保 lldb-dap 位于 PATH' },
  gdb: {
    kind: 'package',
    command: 'apt install gdb',
    url: 'https://www.sourceware.org/gdb/',
    note: 'macOS 可用 brew install gdb；Windows 可用 MSYS2 安装',
  },
  codelldb: {
    kind: 'download',
    url: 'https://github.com/vadimcn/code-lldb/releases',
    note: '下载对应平台压缩包并置于 PATH',
  },
  rdbg: { kind: 'package', command: 'gem install debug' },
  'js-debug-adapter': { kind: 'package', command: 'npm install -g @vscode/js-debug-adapter' },
  netcoredbg: {
    kind: 'download',
    url: 'https://github.com/Samsung/netcoredbg/releases',
    note: '下载对应平台二进制并置于 PATH',
  },
  'kotlin-debug-adapter': {
    kind: 'download',
    url: 'https://github.com/fwcd/kotlin-debug-adapter/releases',
    note: '下载可执行文件并置于 PATH',
  },
  'php-debug-adapter': { kind: 'download', note: '从官方发布页获取对应平台可执行文件并置于 PATH' },
  'bash-debug-adapter': { kind: 'download', note: '从官方发布页获取对应平台可执行文件并置于 PATH' },
  'dart-debug-adapter': {
    kind: 'toolchain',
    url: 'https://dart.dev/get-dart',
    note: '随 Dart SDK 提供，安装后确保 dart 位于 PATH',
  },
  'flutter-debug-adapter': {
    kind: 'toolchain',
    url: 'https://docs.flutter.dev/get-started/install',
    note: '随 Flutter SDK 提供，安装后确保 dart 位于 PATH',
  },
  'elixir-ls-debugger': {
    kind: 'download',
    url: 'https://github.com/elixir-lsp/elixir-ls/releases',
    note: '下载发行包并置于 PATH',
  },
};

/**
 * 由结构化安装方式派生一行人类可读提示。
 * @param install 安装元数据
 * @param command 适配器命令
 * @returns 提示文案
 */
function formatInstallHint(install: DapAdapterInstall, command: string): string {
  switch (install.kind) {
    case 'package':
      return `安装：${install.command ?? install.note ?? `请通过包管理器安装命令 '${command}'`}`;
    case 'toolchain':
      return `随工具链提供：${install.note ?? `请安装提供命令 '${command}' 的 SDK 并确保位于 PATH`}`;
    case 'download':
      return `下载：${install.url ?? install.note ?? '请从官方发布页获取并置于 PATH'}`;
    default:
      return `请确认命令 '${command}' 已安装并位于 PATH`;
  }
}

/**
 * 组装适配器条目（可用性 + 结构化安装方式 + 一行提示）。
 * @param entry 适配器可用性探测结果
 * @returns 呈现条目
 */
function toAdapterItem(entry: DapAdapterAvailability): DapAdapterItem {
  const { adapter } = entry;
  const available = entry.commandPath !== null;
  const install = ADAPTER_INSTALL_METADATA[adapter.id] ?? UNKNOWN_INSTALL;
  return {
    id: adapter.id,
    command: adapter.command,
    commandPath: entry.commandPath,
    available,
    languages: adapter.languages ?? [],
    fileTypes: adapter.fileTypes ?? [],
    ...(adapter.transport !== undefined ? { transport: adapter.transport } : {}),
    ...(adapter.acceptsDirectoryProgram !== undefined
      ? { acceptsDirectoryProgram: adapter.acceptsDirectoryProgram }
      : {}),
    install,
    installHint: available
      ? `适配器 '${adapter.id}' 可用：命令 ${adapter.command}（路径 ${entry.commandPath}）`
      : `适配器 '${adapter.id}' 不可用：${formatInstallHint(install, adapter.command)}`,
  };
}

/** 读取请求体（非对象回退空对象） */
function readBody(props: { requestBody?: { body?: unknown } }): Record<string, unknown> {
  const body = props?.requestBody?.body;
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

/**
 * 校验 cwd：必须为绝对路径且是已存在目录，否则忽略。
 * @param value 客户端传入值
 * @returns 可信绝对目录；不合法返回 null
 */
function resolveSafeCwd(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || !path.isAbsolute(trimmed)) {
    return null;
  }
  try {
    return statSync(trimmed).isDirectory() ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * 判断目录是否命中根标记（含 * 的标记按后缀匹配，其余按相对路径存在性判断）。
 * @param dir 目录
 * @param marker 根标记
 * @param names 目录顶层条目名
 * @returns 是否命中
 */
function matchesMarker(dir: string, marker: string, names: string[]): boolean {
  const starIndex = marker.indexOf('*');
  if (starIndex >= 0) {
    const suffix = marker.slice(starIndex + 1);
    return names.some((name) => name.endsWith(suffix));
  }
  return existsSync(path.join(dir, marker));
}

/**
 * 按 cwd 顶层根标记推断推荐适配器（命中数最高胜出，同分按登记顺序，无命中省略）。
 * @param cwd 已校验的绝对目录
 * @param entries 适配器探测结果
 * @returns 推荐适配器标识；无法推断返回 undefined
 */
function pickRecommendedId(cwd: string, entries: DapAdapterAvailability[]): string | undefined {
  let names: string[] = [];
  try {
    names = readdirSync(cwd);
  } catch {
    return undefined;
  }
  let best: { id: string; score: number } | null = null;
  for (const entry of entries) {
    // info .git 仅为版本库标记，不代表语言，不参与推荐计分
    const markers = (entry.adapter.rootMarkers ?? []).filter((marker) => marker !== '.git');
    const score = markers.filter((marker) => matchesMarker(cwd, marker, names)).length;
    if (score > 0 && (best === null || score > best.score)) {
      best = { id: entry.adapter.id, score };
    }
  }
  return best?.id;
}

/** /ide/dap/adapters：内置适配器清单 + 本机可用性 + 可选 cwd 推荐 */
export async function handleDapAdapters(
  props: LogicFuncProps<DapAdaptersReq, DapAdaptersResp>,
): Promise<DapAdaptersResp> {
  const entries = listAvailableDapAdapters();
  const items = entries.map(toAdapterItem);
  const cwd = resolveSafeCwd(readBody(props).cwd);
  const recommendedId = cwd ? pickRecommendedId(cwd, entries) : undefined;
  return {
    ok: true,
    adapters: items,
    availableIds: items.filter((item) => item.available).map((item) => item.id),
    ...(recommendedId !== undefined ? { recommendedId } : {}),
  };
}
