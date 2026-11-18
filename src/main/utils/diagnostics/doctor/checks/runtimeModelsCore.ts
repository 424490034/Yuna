// info 模型可用性判定纯核心：配置解析结果 → 诊断结论（便于单测注入快照）

import type { DoctorProbeOutcome } from '../types';

/** 模型解析失败类别 */
export type RuntimeModelFailureKind =
  | 'credential-missing'
  | 'provider-missing'
  | 'request-name-missing'
  | 'no-entry';

/** 模型解析快照 */
export interface RuntimeModelSnapshot {
  /** 是否解析成功 */
  readonly ok: boolean;
  /** 命中的模型条目/模型 id（成功时） */
  readonly modelId?: string;
  /** 失败类别 */
  readonly failureKind?: RuntimeModelFailureKind;
  /** 失败原因 */
  readonly error?: string;
}

/**
 * 判定模型可用性（配置与凭据层面；不做网络探测）
 *
 * @param snapshot 模型解析快照
 * @returns 诊断结论
 */
export function evaluateModelAvailability(
  snapshot: RuntimeModelSnapshot,
): DoctorProbeOutcome<'runtime-models-available'> {
  const evidence = snapshot.modelId
    ? [{ key: 'model', value: snapshot.modelId, dataClass: 'public' as const }]
    : [];
  if (snapshot.ok) {
    return { status: 'pass', devMessage: '当前模型可解析', evidence };
  }
  if (snapshot.failureKind === 'no-entry') {
    return {
      status: 'warn',
      attribution: 'user-fixable',
      detail: { variant: 'no-model-configured' },
      actions: [],
      devMessage: snapshot.error ?? '尚未配置模型',
      evidence,
    };
  }
  if (snapshot.failureKind === 'credential-missing') {
    return {
      status: 'warn',
      attribution: 'user-fixable',
      detail: { variant: 'credentials-missing' },
      actions: [],
      devMessage: snapshot.error ?? '模型凭据缺失',
      evidence,
    };
  }
  return {
    status: 'fail',
    attribution: 'app-bug',
    detail: { variant: 'unresolvable' },
    actions: [],
    devMessage: snapshot.error ?? '模型无法解析',
    evidence,
  };
}
