// info useAgentSessionInit — 按 agentId 解析确定性会话 ID 并预热运行时连接
// info 每个 Agent 固定一个会话（当前只传 agentId，接口预留可选 workspacePath），切换 Agent 时丢弃过期响应
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useAgentSessionPrewarm,
  useAgentSessionResolve,
} from '../../../../../apis/aiRuntime/agentSession';
import type {
  AgentSessionInitResult,
  AgentSessionPhase,
} from '../types/agentChat';

// info 组件挂载 / Agent 切换时初始化会话
export function useAgentSessionInit(agentId: string): AgentSessionInitResult {
  // info 解析出的会话 ID
  const [sessionId, setSessionId] = useState<string | null>(null);
  // info 当前初始化阶段
  const [phase, setPhase] = useState<AgentSessionPhase>('loading');

  // info AgentSession API hooks（resolve 获取会话 ID + prewarm 预热连接）
  const [, resolveFetch] = useAgentSessionResolve();
  const [, prewarmFetch] = useAgentSessionPrewarm();

  // info 用 ref 固定 API 回调，避免 effect 依赖函数引用
  const resolveRef = useRef(resolveFetch);
  resolveRef.current = resolveFetch;
  const prewarmRef = useRef(prewarmFetch);
  prewarmRef.current = prewarmFetch;
  // info 请求序号：切换 Agent 后丢弃旧请求结果
  const runIdRef = useRef(0);

  // info 执行一次解析与预热
  const start = useCallback((id: string) => {
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    setSessionId(null);
    setPhase('loading');
    void (async () => {
      try {
        const response = await resolveRef.current({ data: { agentId: id } });
        const resolvedSessionId = response?.data?.data?.sessionId ?? '';
        if (runIdRef.current !== runId) return;
        if (!resolvedSessionId) {
          setPhase('error');
          return;
        }
        setSessionId(resolvedSessionId);
        await prewarmRef.current({ data: { sessionId: resolvedSessionId } });
        if (runIdRef.current !== runId) return;
        setPhase('ready');
      } catch {
        if (runIdRef.current !== runId) return;
        setPhase('error');
      }
    })();
  }, []);

  // info 最新启动函数镜像（effect 仅依赖 agentId，避免依赖函数引用）
  const startRef = useRef(start);
  startRef.current = start;

  // info Agent 变化时重新解析（首次挂载与原地切换 Agent 都生效）
  useEffect(() => {
    startRef.current(agentId);
  }, [agentId]);

  // info 初始化失败后重试当前 Agent
  const retry = useCallback(() => {
    startRef.current(agentId);
  }, [agentId]);

  return { sessionId, phase, retry };
}
