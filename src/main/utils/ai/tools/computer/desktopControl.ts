// info 桌面控制工具：点击/移动/输入/按键/快捷键/拖拽/滚动与 worker 停止/恢复
// info 输入类动作必须经审批与 computer.control 安全门；文本原文不进结果，敏感输入不外泄

import {
  createDesktopBackend,
  DesktopError,
  endComputerDisplayTurn,
  getDesktopInputController,
  isDesktopError,
  normalizeInputAction,
  noteComputerActivity,
} from '../../../aiRuntime/ide/computer';
import { getRequestContextValue } from '../../../aiRuntime/core/requestContext';
import { getGlobalPolicySnapshot } from '../../../aiRuntime/core/toolAdapter';
import { getRequestContext } from '../../../aiRuntime/core/requestContext';
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';
import {
  buildAction,
  isDesktopControlInputAction,
  manageSummary,
  parameters,
  SAFE_ACTIONS,
  type DesktopControlParams,
} from './desktopControlParams';

export { isDesktopControlInputAction };

/** 读取会话是否处于只读模式 */
function isReadOnlySession(): boolean {
  const snapshot = getGlobalPolicySnapshot();
  if (snapshot?.getPermissionMode() === 'plan') {
    return true;
  }
  const context = getRequestContext();
  return context?.readOnly === true;
}

/** 读取是否存在可交互 UI（无头渠道默认拒绝） */
function hasInteractiveUi(): boolean {
  const context = getRequestContext();
  if (!context) {
    return true;
  }
  return context.headless !== true && context.noInteractiveUI !== true;
}

/** 模型可见输出 */
function desktopControlModelOutput(output: unknown): ToolModelOutput {
  if (typeof output !== 'object' || output === null) {
    return { type: 'text', value: String(output) };
  }
  const details = (output as { details?: unknown }).details;
  return { type: 'json', value: details ?? output };
}

/** 把执行异常转为工具错误 */
function toToolError(error: unknown) {
  if (isDesktopError(error)) {
    return toolError({
      message: error.hint ? `${error.message}（${error.hint}）` : error.message,
      details: { code: error.code },
    });
  }
  const message = error instanceof Error ? error.message : String(error);
  return toolError({ message });
}

/** 执行状态查询 */
async function executeStatus(): Promise<unknown> {
  const backend = createDesktopBackend();
  const controller = getDesktopInputController();
  return {
    capabilities: await backend.capabilities(),
    supervisor: controller.status(),
  };
}

/** 执行管理动作 */
async function executeManage(
  action: (typeof SAFE_ACTIONS)[number],
): Promise<unknown> {
  const controller = getDesktopInputController();
  if (action === 'status') {
    return executeStatus();
  }
  if (action === 'stop') {
    await controller.stop();
  } else if (action === 'cancel') {
    await controller.cancel();
  } else if (action === 'force_stop') {
    await controller.forceKill();
  } else if (action === 'close_session') {
    // info 关闭会话：停止输入 worker 并释放显示持有，避免后台常亮与孤儿进程
    await controller.stop();
    endComputerDisplayTurn(getRequestContextValue<string>('conversationId'));
  } else {
    await controller.resume();
  }
  return { supervisor: controller.status() };
}

/** 执行打开应用（非输入注入，但需要交互式可写会话） */
async function executeOpenApplication(
  params: DesktopControlParams,
): Promise<unknown> {
  const target = (params.target ?? '').trim();
  if (target === '') {
    throw new DesktopError(
      'INVALID_ARGUMENT',
      'open_application 需要 target',
      '请提供应用名、可执行文件或文档路径。',
    );
  }
  if (isReadOnlySession()) {
    throw new DesktopError(
      'READ_ONLY',
      '当前会话为只读模式，禁止打开应用',
      '只读模式仅允许截图与控件树读取；如需启动应用，请切换到可写会话模式。',
    );
  }
  if (!hasInteractiveUi()) {
    throw new DesktopError(
      'HEADLESS_REFUSED',
      '当前调用没有可交互界面，无法获得用户批准',
      '请在 IDE 窗口内交互执行；无头/子代理会话只允许只读能力探测。',
    );
  }
  const ownerId = getRequestContextValue<string>('conversationId');
  noteComputerActivity(ownerId);
  const backend = createDesktopBackend();
  const result = await backend.openApplication({
    target,
    ...(params.app ? { app: params.app } : {}),
  });
  return {
    ...result,
    approvalKey: 'computer.control',
    display: getDesktopInputController().status(),
  };
}

/** 桌面控制工具 */
export const desktopControl: AnyAgentTool<DesktopControlParams> = {
  name: 'desktopControl',
  description:
    '控制本机桌面：移动/点击/双击/拖拽/滚动鼠标、输入文本、按键与快捷键，打开应用（open_application），并支持停止/取消/强制终止输入 worker 与关闭会话（close_session）。' +
    '坐标统一为物理像素，与 desktopInspect 截图坐标帧一致：指定 displayId 时 x/y 相对该显示器左上角，否则为虚拟屏幕绝对坐标。' +
    '输入注入当前仅 Windows 后端可用；打开应用支持 Windows/macOS/Linux X11。' +
    '任何控制动作默认逐次审批（computer.control）；只读模式、锁屏、安全桌面、无人值守与无交互 UI 会话一律拒绝并给出原因。' +
    '用户按 Escape 会停止输入，之后必须由用户确认并调用 resume 才能恢复。输入文本只返回字符数，不回显原文。',
  parameters,
  category: 'automation',
  readOnly: false,
  dangerous: true,
  timeout: 120_000,
  // info 输入类动作与 resume 必须审批；停止/取消/强制终止/状态免审批，便于随时止损
  needsApprovalInput: (input) => isDesktopControlInputAction(input.action),
  toModelOutput: ({ output }) => desktopControlModelOutput(output),
  execute: async (params: DesktopControlParams) => {
    // info 管理动作走直接执行；resume 虽需审批，但同样由管理分支执行
    if (SAFE_ACTIONS.some((name) => name === params.action)) {
      try {
        return toolOk({
          summary: manageSummary(params.action),
          details: await executeManage(params.action as (typeof SAFE_ACTIONS)[number]),
        });
      } catch (error) {
        if (isDesktopError(error)) {
          return toolError({
            message: error.hint ? `${error.message}（${error.hint}）` : error.message,
            details: { code: error.code },
          });
        }
        const message = error instanceof Error ? error.message : String(error);
        return toolError({ message });
      }
    }
    if (params.action === 'open_application') {
      try {
        return toolOk({
          summary: '应用启动请求已执行',
          details: await executeOpenApplication(params),
        });
      } catch (error) {
        return toToolError(error);
      }
    }
    const rawAction = buildAction(params);
    if (!rawAction) {
      return toolError({
        message: '输入动作缺少必填参数（坐标/文本/按键/滚动量）',
      });
    }
    const normalized = normalizeInputAction(rawAction);
    if (!normalized.ok) {
      return toolError({ message: normalized.reason });
    }
    try {
      // info 输入动作前持有显示：轮次内维持到轮次结束，轮次外按宽限期
      noteComputerActivity(getRequestContextValue<string>('conversationId'));
      const outcome = await getDesktopInputController().execute({
        action: normalized.value,
        ...(params.displayId ? { displayId: params.displayId } : {}),
        readOnlyMode: isReadOnlySession(),
        interactiveUi: hasInteractiveUi(),
      });
      return toolOk({
        summary: '桌面输入动作已执行',
        details: {
          ...outcome,
          approvalKey: 'computer.control',
        },
      });
    } catch (error) {
      if (isDesktopError(error)) {
        return toolError({
          message: error.hint ? `${error.message}（${error.hint}）` : error.message,
          details: { code: error.code },
        });
      }
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};
