// info Tern 工具桥核心：把浏览器工具动作映射到真实 Tern 会话与目标操作
// info 不合成目标、不静默回退；缺失目标或远端失败都以结构化错误返回

import { type TernTarget } from './browserTernCore';
import { TernSession, type TernSessionState } from './browserTernSessionCore';
import {
  mapTernToolError,
  readOptions,
  readOptionalToken,
  readPoint,
  readRequiredText,
  readRequiredToken,
} from './browserTernToolErrors';
import {
  isTernToolAction,
  type TernToolBridge,
  type TernToolInput,
  type TernToolResult,
  type TernToolTargetAction,
  type TernToolTargetResult,
} from './browserTernToolTypes';

export { TERN_TOOL_ACTIONS, isTernToolAction } from './browserTernToolTypes';
export type {
  TernToolAction,
  TernToolBridge,
  TernToolError,
  TernToolErrorCode,
  TernToolFailure,
  TernToolInput,
  TernToolListResult,
  TernToolResult,
  TernToolStatusResult,
  TernToolSuccess,
  TernToolTargetAction,
  TernToolTargetResult,
} from './browserTernToolTypes';

/** 读取当前选择与状态字段 */
function selectionOf(session: TernSession): { selectedTarget?: string; state: TernSessionState } {
  /** 当前会话快照 */
  const snapshot = session.snapshot;
  return {
    ...(snapshot.selectedTarget !== undefined ? { selectedTarget: snapshot.selectedTarget } : {}),
    state: snapshot.state,
  };
}

/** 构造目标动作成功结果 */
function targetResult(
  input: { action: TernToolTargetAction; session: TernSession; target: TernTarget },
): TernToolTargetResult {
  return { ok: true, action: input.action, target: input.target, ...selectionOf(input.session) };
}

/** 执行一次 Tern 工具动作 */
export async function runTernToolAction(
  session: TernSession,
  input: TernToolInput,
): Promise<TernToolResult> {
  /** 去空白后的动作名 */
  const action = typeof input.action === 'string' ? input.action.trim() : '';
  if (!isTernToolAction(action)) {
    return {
      ok: false,
      action,
      error: { code: 'invalid-action', message: `不支持的 Tern 工具动作：${action || '<empty>'}` },
    };
  }
  try {
    /** 本次操作参数 */
    const options = readOptions(input);
    switch (action) {
      case 'status': {
        /** 真实面板状态 */
        const status = await session.status(options);
        /** 当前会话快照 */
        const snapshot = session.snapshot;
        return {
          ok: true,
          action,
          status,
          targets: [...snapshot.targets],
          ...(snapshot.selectedTarget !== undefined
            ? { selectedTarget: snapshot.selectedTarget }
            : {}),
          state: snapshot.state,
          reconnects: snapshot.reconnects,
        };
      }
      case 'tabs':
      case 'targets': {
        /** 真实目标列表 */
        const targets = await session.listTargets(options);
        return { ok: true, action, targets, ...selectionOf(session) };
      }
      case 'select': {
        /** 真实选中的目标 */
        const target = await session.selectTarget(readRequiredToken(input.target, '目标查询'), options);
        return targetResult({ action, session, target });
      }
      case 'open': {
        /** 打开后的目标 */
        const target = await session.openTarget(
          readOptionalToken(input.target, '目标编号'),
          readOptionalToken(input.url, '打开地址'),
          options,
        );
        return targetResult({ action, session, target });
      }
      case 'close': {
        /** 关闭后的目标 */
        const target = await session.closeTarget(
          readOptionalToken(input.target, '目标编号'),
          options,
        );
        return targetResult({ action, session, target });
      }
      case 'focus': {
        /** 聚焦后的目标 */
        const target = await session.focusTarget(
          readOptionalToken(input.target, '目标编号'),
          options,
        );
        return targetResult({ action, session, target });
      }
      case 'click': {
        /** 校验后的点击坐标 */
        const point = readPoint(input);
        /** 点击后的目标 */
        const target = await session.clickTarget(
          readOptionalToken(input.target, '目标编号'),
          point,
          options,
        );
        return targetResult({ action, session, target });
      }
      case 'type': {
        /** 校验后的输入文本 */
        const text = readRequiredText(input.text, '输入文本');
        /** 输入后的目标 */
        const target = await session.typeTarget(
          readOptionalToken(input.target, '目标编号'),
          text,
          options,
        );
        return targetResult({ action, session, target });
      }
      case 'key': {
        /** 校验后的按键名称 */
        const key = readRequiredToken(input.key, '按键名称');
        /** 按键后的目标 */
        const target = await session.keyTarget(
          readOptionalToken(input.target, '目标编号'),
          key,
          options,
        );
        return targetResult({ action, session, target });
      }
    }
  } catch (error) {
    return { ok: false, action, error: mapTernToolError(error) };
  }
}

/** 基于真实会话创建工具桥 */
export function createTernToolBridge(session: TernSession): TernToolBridge {
  return {
    session,
    run: async (input) => await runTernToolAction(session, input),
    close: () => session.close(),
  };
}
