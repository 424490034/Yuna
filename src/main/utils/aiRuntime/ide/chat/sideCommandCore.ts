/**
 * 侧路命令解析内核
 *
 * 口径：
 * - 仅消息起始或行首的 `/name` token 触发命令发现扫描，普通路径文本零额外 IO；
 * - 同名命令优先级与普通轮一致：设置域 > 磁盘 > 插件；
 * - 遵守能力源启停：插件源关闭时插件命令不参与，禁用来源的条目被过滤。
 */
import type { CapabilitySourceOverrides } from '../../../../../shared/ide/capabilitySources';
import { isCapabilitySourceEnabled } from '../../../../../shared/ide/capabilitySources';
import {
  resolveSideCommandQuestion,
  type AgentPrepCommand,
  type SideCommandResolution,
} from './agentMessagePrepCore';

/** 行首斜杠命令探针（消息起始或任意行首；行内路径斜杠不触发） */
const SIDE_COMMAND_PROBE_RE = /^[ \t]*\/[\w-]+(?=\s|$)/m;

/**
 * 判断输入是否含可扫描的斜杠命令 token。
 * @param text 用户原始输入
 * @returns 是否需要进行命令发现
 */
export function hasSideCommandProbe(text: string): boolean {
  return SIDE_COMMAND_PROBE_RE.test(text);
}

/** 侧路命令来源集合 */
export interface SideCommandSources {
  /** 设置域命令 */
  userCommands: readonly AgentPrepCommand[];
  /** 磁盘文件命令 */
  diskCommands: readonly AgentPrepCommand[];
  /** 插件命令 */
  pluginCommands: readonly AgentPrepCommand[];
  /** 插件来源是否启用 */
  pluginSourceEnabled: boolean;
  /** 能力源启停覆盖 */
  overrides: CapabilitySourceOverrides;
}

/**
 * 按普通轮优先级组装侧路候选命令，并应用能力源启停过滤。
 * @param sources 各来源命令与启停状态
 * @returns 组装后的候选命令（设置域 > 磁盘 > 插件）
 */
export function composeSideCommandCandidates(
  sources: SideCommandSources,
): AgentPrepCommand[] {
  const commands = [
    ...sources.userCommands,
    ...sources.diskCommands,
    ...(sources.pluginSourceEnabled ? sources.pluginCommands : []),
  ];
  // info 缺省来源视为始终启用，与普通轮过滤口径一致
  return commands.filter(
    (command) =>
      !command.source ||
      isCapabilitySourceEnabled(sources.overrides, command.source),
  );
}

/**
 * 解析命中的 side:true 文件命令。
 * @param params 用户输入与来源命令集合
 * @returns 侧问命令与展开后的问题；未命中或未启用时 null
 */
export function resolveSideCommandFromSources(
  params: SideCommandSources & { text: string },
): SideCommandResolution | null {
  if (!hasSideCommandProbe(params.text)) {
    return null;
  }
  return resolveSideCommandQuestion(
    params.text,
    composeSideCommandCandidates(params),
  );
}
