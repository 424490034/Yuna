/**
 * 会话包 RPC 路由入口
 *
 * 口径：
 * - 默认依赖把会话根与包目录固定到应用数据目录；
 * - 业务处理位于会话包 RPC 核心，本文件只负责装配与导出。
 */

import os from 'node:os';
import path from 'node:path';

import { app } from 'electron';

import type { LogicFuncProps } from '../../router';
import { createFsSessionPackStorage } from '../../../aiRuntime/ide/session/sessionPackStorage';
import { defaultAgyRoot } from '../../../aiRuntime/ide/session/foreignSessionAgyDiscoveryCore';
import { handleSessionPackRpc } from './sessionPackRpcCore';
import type {
  SessionPackRpcDeps,
  SessionPackRpcReq,
  SessionPackRpcResp,
} from './sessionPackRpcShared';

/** 路由 props 别名 */
type Props = LogicFuncProps<SessionPackRpcReq, SessionPackRpcResp>;

export { handleSessionPackRpc };
export type { SessionPackRpcDeps, SessionPackRpcReq, SessionPackRpcResp };

/** 构造默认依赖（会话根与包目录均位于应用数据目录） */
function createDefaultDeps(): SessionPackRpcDeps {
  const userData = app.getPath('userData');
  return {
    storage: createFsSessionPackStorage({
      sessionRoot: path.join(userData, 'yuna-sessions'),
    }),
    packsDirectory: path.join(userData, 'yuna-packs'),
    sessionRoot: path.join(userData, 'yuna-sessions'),
    foreignClaudeRoot: path.join(os.homedir(), '.claude'),
    foreignCodexRoot: path.join(os.homedir(), '.codex'),
    foreignAgyRoot: defaultAgyRoot(),
    transcriptsRoot: path.join(userData, 'subagent_transcripts'),
  };
}

/** /ide/session-pack/rpc：会话包导出与导入 */
export default async function (props: Props): Promise<SessionPackRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as SessionPackRpcReq;
  return handleSessionPackRpc(body, createDefaultDeps());
}
