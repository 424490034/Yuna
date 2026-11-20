// info 抽屉交互门接线：cfg 审批 / 用户输入 / 错误上限 / 首包预警由面板真实承载
import { useCallback, useRef, useState } from 'react';
import type {
  AgentUserInputRequest,
  AgentUserInputSubmission,
  CfgApprovalDecision,
  CfgApprovalPayload,
  FirstChunkGatePayload,
  MistakeLimitPayload,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaPanelProps } from './types';

// info 平台壳类型
type YunaShell = NonNullable<Window['yunaShell']>;

// info hook 入参
export interface UseYunaInteractionGatesParams {
  // info 平台壳（未安装时为空）
  shell: YunaShell | undefined;
}

// info hook 输出：门载荷 + 回写 + 运行时 setter
export interface YunaInteractionGatesApi {
  // info cfg 写审批卡
  cfgApprovalRequest: CfgApprovalPayload | null;
  // info 用户输入请求
  userInputRequest: AgentUserInputRequest | null;
  // info 错误上限确认
  mistakeLimitRequest: MistakeLimitPayload | null;
  // info 首包预警
  firstChunkGateRequest: FirstChunkGatePayload | null;
  // info cfg 回写中
  cfgApprovalSubmitting: boolean;
  // info 回写决策
  respondCfgApproval: (decision: CfgApprovalDecision) => Promise<void>;
  // info 提交用户输入答案（含选项备注）
  onUserInputSubmit: (submission: AgentUserInputSubmission) => Promise<void>;
  // info 错误上限决策（continue/stop/hint）
  respondMistakeLimit: (action: 'continue' | 'stop' | 'hint', hint?: string) => Promise<void>;
  // info 首包预警决策（continue/stop）
  respondFirstChunkGate: (action: 'continue' | 'stop') => Promise<void>;
  // info 运行时事件 setter（与 yunaEmbeddedRuntime 契约同形）
  setCfgApprovalRequest: (value: unknown) => void;
  setRootUserInputRequest: (threadId: string, request: unknown) => void;
  setMistakeLimitRequest: (value: unknown) => void;
  setFirstChunkGateRequest: (value: unknown) => void;
  // info 切换会话/新一轮时清理全部门
  resetInteractionGates: () => void;
}

// info 对象载荷判定
function asObject<T>(value: unknown): T | null {
  return value && typeof value === 'object' ? (value as T) : null;
}

// info 抽屉交互门 hook
export function useYunaInteractionGates(
  params: UseYunaInteractionGatesParams,
): YunaInteractionGatesApi {
  const { shell } = params;
  const [cfgApprovalRequest, setCfgState] = useState<CfgApprovalPayload | null>(null);
  const [userInputRequest, setUserInputState] = useState<AgentUserInputRequest | null>(null);
  const [mistakeLimitRequest, setMistakeState] = useState<MistakeLimitPayload | null>(null);
  const [firstChunkGateRequest, setFirstChunkState] = useState<FirstChunkGatePayload | null>(null);
  const [cfgApprovalSubmitting, setCfgApprovalSubmitting] = useState(false);
  // info 同事件循环重复提交门闩
  const submittingRef = useRef(false);

  // info 运行时 setter：对象即挂载，空值即清理
  const setCfgApprovalRequest = useCallback((value: unknown) => {
    setCfgState(asObject<CfgApprovalPayload>(value));
  }, []);
  const setRootUserInputRequest = useCallback((_threadId: string, request: unknown) => {
    setUserInputState(asObject<AgentUserInputRequest>(request));
  }, []);
  const setMistakeLimitRequest = useCallback((value: unknown) => {
    setMistakeState(asObject<MistakeLimitPayload>(value));
  }, []);
  const setFirstChunkGateRequest = useCallback((value: unknown) => {
    setFirstChunkState(asObject<FirstChunkGatePayload>(value));
  }, []);

  // info 统一回写：主进程受理后清卡，失败保留供重试
  const invokeAndClear = useCallback(
    async (
      channel: string,
      payload: Record<string, unknown>,
      clear: () => void,
    ): Promise<void> => {
      if (!shell) {
        return;
      }
      try {
        const result = (await shell.invoke(channel, payload)) as { ok?: boolean } | null | undefined;
        if (result?.ok !== false) {
          clear();
        }
      } catch {
        // info 回写异常保留卡片，用户可再次提交
      }
    },
    [shell],
  );

  // info cfg 三态审批回写
  const respondCfgApproval = useCallback(
    async (decision: CfgApprovalDecision): Promise<void> => {
      const request = cfgApprovalRequest;
      if (!request || submittingRef.current) {
        return;
      }
      submittingRef.current = true;
      setCfgApprovalSubmitting(true);
      try {
        await invokeAndClear(
          'agent:cfgApprovalRespond',
          { approvalId: request.approvalId, decision },
          () => setCfgState(null),
        );
      } finally {
        submittingRef.current = false;
        setCfgApprovalSubmitting(false);
      }
    },
    [cfgApprovalRequest, invokeAndClear],
  );

  // info 用户输入回写
  const onUserInputSubmit = useCallback(
    async (submission: AgentUserInputSubmission): Promise<void> => {
      const request = userInputRequest;
      if (!request || submittingRef.current) {
        return;
      }
      submittingRef.current = true;
      try {
        await invokeAndClear(
          'agent:userInputRespond',
          {
            requestId: request.requestId,
            data: submission.data,
            ...(submission.optionNotes?.length
              ? { optionNotes: submission.optionNotes }
              : {}),
            ...(submission.aborted ? { aborted: true } : {}),
          },
          () => setUserInputState(null),
        );
      } finally {
        submittingRef.current = false;
      }
    },
    [invokeAndClear, userInputRequest],
  );

  // info 错误上限决策回写
  const respondMistakeLimit = useCallback(
    async (action: 'continue' | 'stop' | 'hint', hint?: string): Promise<void> => {
      const request = mistakeLimitRequest;
      if (!request || submittingRef.current) {
        return;
      }
      submittingRef.current = true;
      try {
        await invokeAndClear(
          'agent:mistakeLimitRespond',
          {
            recoveryId: request.recoveryId,
            action,
            ...(hint !== undefined ? { hint } : {}),
          },
          () => setMistakeState(null),
        );
      } finally {
        submittingRef.current = false;
      }
    },
    [invokeAndClear, mistakeLimitRequest],
  );

  // info 首包预警决策回写
  const respondFirstChunkGate = useCallback(
    async (action: 'continue' | 'stop'): Promise<void> => {
      const request = firstChunkGateRequest;
      if (!request || submittingRef.current) {
        return;
      }
      submittingRef.current = true;
      try {
        await invokeAndClear(
          'agent:firstChunkGateRespond',
          { gateId: request.gateId, action },
          () => setFirstChunkState(null),
        );
      } finally {
        submittingRef.current = false;
      }
    },
    [firstChunkGateRequest, invokeAndClear],
  );

  // info 清理全部门（切换会话/新建轮次）
  const resetInteractionGates = useCallback(() => {
    setCfgState(null);
    setUserInputState(null);
    setMistakeState(null);
    setFirstChunkState(null);
    submittingRef.current = false;
    setCfgApprovalSubmitting(false);
  }, []);

  return {
    cfgApprovalRequest,
    userInputRequest,
    mistakeLimitRequest,
    firstChunkGateRequest,
    cfgApprovalSubmitting,
    respondCfgApproval,
    onUserInputSubmit,
    respondMistakeLimit,
    respondFirstChunkGate,
    setCfgApprovalRequest,
    setRootUserInputRequest,
    setMistakeLimitRequest,
    setFirstChunkGateRequest,
    resetInteractionGates,
  };
}

// info 供宿主直接透传到 AgentChatPanel 的字段集合
export type YunaInteractionGatePanelProps = Pick<
  YunaPanelProps,
  | 'cfgApprovalRequest'
  | 'respondCfgApproval'
  | 'cfgApprovalSubmitting'
  | 'userInputRequest'
  | 'onUserInputSubmit'
  | 'mistakeLimitRequest'
  | 'respondMistakeLimit'
  | 'firstChunkGateRequest'
  | 'respondFirstChunkGate'
>;
