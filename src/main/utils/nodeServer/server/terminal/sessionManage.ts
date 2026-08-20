// info 终端会话管理 REST handler（复用 remoteTerminalManager 完整会话管理，支持外部 API 调用测试）
// info 端点：create / list / read / write / destroy + code-cli/build-order

import {
  remoteTerminalManager,
  type RemoteTerminalSessionSnapshot,
  type RemoteTerminalSessionSummary,
} from '../../../remoteTerminal/manager';
import {
  buildCodeCliTerminalOrder,
  type CodeCliTerminalOrder,
} from '../../../aiRuntime/codeCli/terminalSwitch';

// info 创建会话入参
export type TerminalSessionCreateBody = {
  // info 工作目录
  cwd?: string;
  // info 列数/行数（缺省用默认值）
  cols?: number;
  rows?: number;
  // info 可选自动执行命令（创建后写入，用于编码 CLI 启动等场景）
  order?: string;
};

// info 创建会话
export async function terminalSessionCreateHandler({
  requestBody,
}: {
  requestBody: { body: TerminalSessionCreateBody };
}): Promise<{
  data: { sessionId: string; pid: number; cwd?: string; createdAt: number };
}> {
  const { cwd, cols, rows, order } = requestBody.body;
  // info 复用 remoteTerminalManager 会话管理，order 由 manager 内部延迟写入
  const created = remoteTerminalManager.create({
    cwd,
    cols: cols ?? 120,
    rows: rows ?? 30,
    order,
  });
  return { data: created };
}

// info 列出所有会话
export async function terminalSessionListHandler(): Promise<{
  data: RemoteTerminalSessionSummary[];
}> {
  return { data: remoteTerminalManager.list() };
}

// info 读取会话输出快照
export async function terminalSessionReadHandler({
  requestBody,
}: {
  requestBody: { body: { sessionId: string } };
}): Promise<{ data: RemoteTerminalSessionSnapshot | null }> {
  const { sessionId } = requestBody.body;
  return { data: remoteTerminalManager.read(sessionId) };
}

// info 写入命令/数据到会话
export async function terminalSessionWriteHandler({
  requestBody,
}: {
  requestBody: { body: { sessionId: string; data: string } };
}): Promise<{ data: { ok: boolean } }> {
  const { sessionId, data } = requestBody.body;
  const ok = remoteTerminalManager.input({ sessionId, data });
  return { data: { ok } };
}

// info 销毁会话
export async function terminalSessionDestroyHandler({
  requestBody,
}: {
  requestBody: { body: { sessionId: string } };
}): Promise<{ data: { ok: boolean } }> {
  const { sessionId } = requestBody.body;
  const ok = remoteTerminalManager.close(sessionId);
  return { data: { ok } };
}

// info 构建终端内启动编码 CLI 的命令结果（含完整命令串、注入 env 与短启动命令）
export async function terminalCodeCliBuildOrderHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: CodeCliTerminalOrder | null }> {
  const { toolId } = requestBody.body;
  return { data: await buildCodeCliTerminalOrder(toolId) };
}
