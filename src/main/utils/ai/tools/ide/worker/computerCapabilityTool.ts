// info 电脑操作能力处理器：驱动本机桌面（能力探测 / 直调方法链 / 关闭会话）
// info 行为准则：能复制就复制（剪贴板粘贴优先于逐字敲击），改写大于重写（原地改写优先于清空重写）
// info 能力包仅随 worker 打包链路分发，主进程依赖树不含该包（故走懒加载 + 可注入工厂）

import type { IdeComputerController, IdeComputerPrelude } from '@oh-my-pi/pi-coding-agent/tools/computer';

import {
  COMPUTER_CAPABILITY_DESCRIPTION,
  COMPUTER_CAPABILITY_PARAMETERS,
} from '../capabilityToolCatalog';
import { isReadOnlyComputerAction } from '../computerActionPolicy';
import {
  toCapabilityToolResult,
  type CapabilityToolHandler,
  type CapabilityToolSession,
} from './capabilityToolTypes';
import { createDesktopController } from './computerDesktopSession';

export {
  COMPUTER_CAPABILITY_DESCRIPTION,
  COMPUTER_CAPABILITY_PARAMETERS,
  isReadOnlyComputerAction,
};

/** 电脑操作能力工厂（可注入替身便于单测；默认懒加载上游实现） */
export type ComputerPreludeFactory = (
  session: CapabilityToolSession,
  createController: () => IdeComputerController,
) => Promise<IdeComputerPrelude> | IdeComputerPrelude;

/** 默认工厂：懒加载上游电脑操作能力 */
const defaultComputerPreludeFactory: ComputerPreludeFactory = async (session, createController) => {
  const upstream = await import('@oh-my-pi/pi-coding-agent/tools/computer');
  return upstream.createComputerPrelude(session, createController);
};

/** 创建电脑操作能力处理器 */
export function createComputerCapabilityTool(
  session: CapabilityToolSession,
  factory: ComputerPreludeFactory = defaultComputerPreludeFactory,
): CapabilityToolHandler {
  // info 桌面会话控制器在处理器生命周期内保持单例（独立进程 + 会话与桌面原生资源复用）
  const controller = createDesktopController(session);
  // info 上游能力句柄懒加载并缓存（能力包按需载入，避免无谓的依赖加载）
  let preludePromise: Promise<IdeComputerPrelude> | null = null;
  /** 取上游能力句柄（首次调用时创建） */
  const ensurePrelude = async (): Promise<IdeComputerPrelude> => {
    preludePromise ??= Promise.resolve(factory(session, () => controller));
    return preludePromise;
  };
  return {
    name: 'computer',
    description: COMPUTER_CAPABILITY_DESCRIPTION,
    parameters: COMPUTER_CAPABILITY_PARAMETERS,
    invoke: async (params: unknown, signal?: AbortSignal) => {
      const prelude = await ensurePrelude();
      const result = await prelude.invoke(params, {
        session,
        toolCallId: 'computer',
        signal,
      });
      return toCapabilityToolResult(result);
    },
    // info 会话释放时关闭桌面会话（释放原生桌面资源与脚本运行时）
    close: async () => {
      await controller.close();
    },
  };
}
