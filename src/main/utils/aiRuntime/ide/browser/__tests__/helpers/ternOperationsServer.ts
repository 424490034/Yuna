// info Tern 操作测试服务：在真实命名管道/Unix 套接字上模拟目标操作协议
// info 只回显真实目标与明确错误，不改变客户端逻辑

import { type Socket } from 'node:net';
import { type TernTarget } from '../../browserTernCore';
import { type TernBlock } from '../../browserTernOperationTypes';
import { startTernTestServer } from './ternWireServer';

/** 测试服务种子 */
export interface TernOperationsSeed {
  /** 初始目标列表 */
  targets: TernTarget[];
  /** 初始块列表 */
  blocks?: TernBlock[];
  /** 面板编号 */
  pane?: number;
}

/** 测试服务句柄 */
export interface TernOperationsServerHandle {
  /** 客户端应连接的套接字路径 */
  socketPath: string;
  /** 当前目标列表（原地更新） */
  targets: TernTarget[];
  /** 收到的请求帧记录 */
  calls: Record<string, unknown>[];
  /** 累计接受过的连接数 */
  connectionCount(): number;
  /** 替换目标列表 */
  setTargets(targets: TernTarget[]): void;
  /** 让下一次指定操作返回远端错误 */
  failNext(op: string, message: string): void;
  /** 让下一次指定操作不响应 */
  hangNext(op: string): void;
  /** 让下一次指定操作断开连接 */
  dropNext(op: string): void;
  /** 关闭服务并清理临时目录 */
  close(): Promise<void>;
}

/** 写出响应帧 */
function respond(socket: Socket, id: unknown, payload: Record<string, unknown>): void {
  socket.write(`${JSON.stringify({ id, ...payload })}\n`);
}

/** 构造远端错误响应 */
function respondError(socket: Socket, id: unknown, message: string): void {
  respond(socket, id, { error: { message } });
}

/** 启动真实操作测试服务 */
export async function startTernOperationsServer(
  seed: TernOperationsSeed,
): Promise<TernOperationsServerHandle> {
  /** 可变目标列表 */
  const targets = seed.targets.map((item) => ({ ...item }));
  /** 块列表 */
  const blocks = (seed.blocks ?? []).map((item) => ({ ...item }));
  /** 请求记录 */
  const calls: Record<string, unknown>[] = [];
  /** 待返回的远端错误 */
  const failures = new Map<string, string>();
  /** 待挂起的操作 */
  const hanging = new Set<string>();
  /** 待断连的操作 */
  const dropping = new Set<string>();
  /** 底层真实服务 */
  const server = await startTernTestServer((line, socket) => {
    /** 解析后的请求帧 */
    const frame = JSON.parse(line) as Record<string, unknown>;
    calls.push(frame);
    /** 操作名 */
    const op = typeof frame.op === 'string' ? frame.op : '';
    if (dropping.delete(op)) {
      socket.destroy();
      return;
    }
    if (hanging.delete(op)) return;
    /** 预设远端错误 */
    const failure = failures.get(op);
    if (failure !== undefined) {
      failures.delete(op);
      respondError(socket, frame.id, failure);
      return;
    }
    /** 请求目标编号 */
    const targetId = typeof frame.target === 'string' ? frame.target : '';
    /** 命中的真实目标 */
    const target = targets.find((item) => item.target === targetId);
    if (op === 'targets') {
      respond(socket, frame.id, { result: { targets } });
      return;
    }
    if (op === 'blocks') {
      respond(socket, frame.id, { result: { blocks } });
      return;
    }
    if (op === 'status') {
      respond(socket, frame.id, {
        result: { ready: true, pane: seed.pane ?? 3, version: 'test', targetCount: targets.length },
      });
      return;
    }
    if (!target) {
      respondError(socket, frame.id, `unknown target ${targetId}`);
      return;
    }
    if (op === 'select') {
      respond(socket, frame.id, { result: { target } });
      return;
    }
    if (op === 'open') {
      if (typeof frame.url === 'string') target.url = frame.url;
      respond(socket, frame.id, { result: { target, opened: true } });
      return;
    }
    if (op === 'close') {
      respond(socket, frame.id, { result: { target, closed: true } });
      return;
    }
    if (op === 'focus') {
      respond(socket, frame.id, { result: { target, focused: true } });
      return;
    }
    if (op === 'click') {
      respond(socket, frame.id, { result: { target, clicked: true } });
      return;
    }
    if (op === 'type') {
      respond(socket, frame.id, { result: { target, typed: true } });
      return;
    }
    if (op === 'key') {
      respond(socket, frame.id, { result: { target, pressed: true } });
      return;
    }
    respondError(socket, frame.id, `unknown op ${op}`);
  });
  return {
    socketPath: server.socketPath,
    targets,
    calls,
    connectionCount: server.connectionCount,
    setTargets: (next) => {
      targets.splice(0, targets.length, ...next.map((item) => ({ ...item })));
    },
    failNext: (op, message) => {
      failures.set(op, message);
    },
    hangNext: (op) => {
      hanging.add(op);
    },
    dropNext: (op) => {
      dropping.add(op);
    },
    close: server.close,
  };
}
