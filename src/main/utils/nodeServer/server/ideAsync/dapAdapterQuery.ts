// info IDE 调试适配器查询路由（只读清单）：内置适配器 + 本机可用性 + 安装提示
// info 仅读取 dapAdapters 既有公开能力，不直连调试会话表

import type { LogicFuncProps } from '../../router';
import { listAvailableDapAdapters, type DapAdapterAvailability } from '../../../aiRuntime/ide/dap/dapAdapters';

/** 适配器条目 */
export interface DapAdapterItem {
  id: string;
  command: string;
  commandPath: string | null;
  available: boolean;
  languages: readonly string[];
  installHint: string;
}

/** 适配器清单响应 */
export interface DapAdaptersResp {
  ok: true;
  adapters: DapAdapterItem[];
  availableIds: string[];
}

/** 各适配器的安装提示（自写文案，按适配器给安装命令或获取途径） */
const ADAPTER_INSTALL_HINTS: Record<string, string> = {
  debugpy: '安装：pip install debugpy',
  dlv: '安装：go install github.com/go-delve/delve/cmd/dlv@latest',
  'lldb-dap': '随 LLVM 工具链提供：安装 LLVM 后确保 lldb-dap 位于 PATH',
  gdb: '安装：通过系统包管理器安装 gdb（如 apt install gdb / brew install gdb）',
  codelldb: '下载：从 codelldb 的 GitHub releases 页面获取对应平台压缩包',
  rdbg: '安装：gem install ruby-debug-ide debase',
  'js-debug-adapter': '安装：npm install -g @vscode/js-debug-adapter',
  netcoredbg: '下载：从 netcoredbg 的 GitHub releases 页面获取对应平台二进制',
  'kotlin-debug-adapter': '下载：从 kotlin-debug-adapter 的 GitHub releases 页面获取可执行文件',
  'php-debug-adapter': '下载：从 php-debug-adapter 的发布页获取可执行文件并置于 PATH',
  'bash-debug-adapter': '下载：从 bash-debug-adapter 的 GitHub releases 页面获取可执行文件',
  'dart-debug-adapter': '随 Dart SDK 提供：安装 Dart SDK 后确保 dart 位于 PATH',
  'flutter-debug-adapter': '随 Flutter SDK 提供：安装 Flutter SDK 后确保 dart 位于 PATH',
  'elixir-ls-debugger': '下载：从 ElixirLS 的 GitHub releases 页面获取发行包并置于 PATH',
};

/**
 * 组装适配器条目（可用性 + 自写安装提示）。
 * @param entry 适配器可用性探测结果
 * @returns 呈现条目
 */
function toAdapterItem(entry: DapAdapterAvailability): DapAdapterItem {
  const available = entry.commandPath !== null;
  return {
    id: entry.adapter.id,
    command: entry.adapter.command,
    commandPath: entry.commandPath,
    available,
    languages: entry.adapter.languages ?? [],
    installHint: available
      ? `适配器 '${entry.adapter.id}' 可用：命令 ${entry.adapter.command}（路径 ${entry.commandPath}）`
      : `适配器 '${entry.adapter.id}' 不可用：${ADAPTER_INSTALL_HINTS[entry.adapter.id] ?? `请确认命令 '${entry.adapter.command}' 已安装并位于 PATH`}`,
  };
}

/** /ide/dap/adapters：内置适配器清单 + 本机可用性 */
export async function handleDapAdapters(
  _props: LogicFuncProps<Record<string, never>, DapAdaptersResp>,
): Promise<DapAdaptersResp> {
  const items = listAvailableDapAdapters().map(toAdapterItem);
  return {
    ok: true,
    adapters: items,
    availableIds: items.filter((item) => item.available).map((item) => item.id),
  };
}
