// info 本地电脑工具应用与剪贴板根方法：应用列表/打开应用、剪贴板读写
// info 打开应用与剪贴板写入属于控制动作，先过只读、无 UI 与锁屏安全门

import { DesktopError } from './errors';
import { assertControlAllowed, assertScreenReady } from './localToolRuntimeControl';
import { jsonResult } from './localToolRuntimeResult';
import { asRecord, asString } from './localToolRuntimeShared';
import type { ComputerToolResult, LocalComputerRuntime } from './localToolRuntimeTypes';

/** 根方法：应用列表 */
export async function rootApplications(
  runtime: LocalComputerRuntime,
  args: unknown[],
): Promise<ComputerToolResult> {
  const filter = asRecord(args[0]);
  const query = asString(filter.query)?.toLowerCase();
  const applications = await runtime.backend.listApplications();
  const items = applications
    .filter((item) => !query || item.name.toLowerCase().includes(query))
    .map((item) => ({
      id: String(item.processId),
      name: item.name,
      path: null,
      running: true,
      pid: item.processId,
    }));
  return jsonResult({ applications: items });
}

/** 根方法：打开应用 */
export async function rootOpenApplication(
  runtime: LocalComputerRuntime,
  args: unknown[],
): Promise<ComputerToolResult> {
  assertControlAllowed(runtime);
  await assertScreenReady(runtime);
  const target = asString(args[0]);
  if (!target) {
    throw new DesktopError('INVALID_ARGUMENT', 'apps.open 需要应用路径或名称');
  }
  const options = asRecord(args[1]);
  const app = asString(options.app) ?? undefined;
  const result = await runtime.backend.openApplication({ target, ...(app ? { app } : {}) });
  return jsonResult(result);
}

/** 根方法：剪贴板读取（只读模式仅允许截图/AX，不允许读取剪贴板） */
export async function rootClipboardRead(runtime: LocalComputerRuntime): Promise<ComputerToolResult> {
  if (runtime.readOnly) {
    throw new DesktopError(
      'READ_ONLY',
      '只读模式禁止读取剪贴板',
      '只读模式只允许截图与辅助功能读取，请切换到可写会话模式。',
    );
  }
  return jsonResult(await runtime.clipboard.read());
}

/** 根方法：剪贴板写入 */
export async function rootClipboardWrite(
  runtime: LocalComputerRuntime,
  args: unknown[],
): Promise<ComputerToolResult> {
  assertControlAllowed(runtime);
  await assertScreenReady(runtime);
  const text = typeof args[0] === 'string' ? args[0] : '';
  return jsonResult(await runtime.clipboard.write(text));
}
