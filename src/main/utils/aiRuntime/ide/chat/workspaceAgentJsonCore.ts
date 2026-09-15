/**
 * .yuna/agent.json 解析纯核心（零 IO）：
 * 合法 → 按键提取三数组（非数组键归空）；损坏 → quarantine 标记（改名隔离 IO 由调用方执行）
 */

/** 项目级 agent 配置切片（rules/skills/subagents 原始条目，归一由消费方执行） */
export type WorkspaceAgentJsonSlice = {
  rules: unknown[];
  skills: unknown[];
  subagents: unknown[];
};

/** 解析结果（quarantined=true 表示 JSON 损坏，调用方隔离文件并按空配置继续） */
export type WorkspaceAgentJsonParseResult = {
  ok: boolean;
  quarantined: boolean;
  slice: WorkspaceAgentJsonSlice;
};

/** 空切片（损坏兜底与缺键归一共用） */
function emptySlice(): WorkspaceAgentJsonSlice {
  return { rules: [], skills: [], subagents: [] };
}

/** 提取数组键：存在且为数组原样返回，否则空数组 */
function pickArray(parsed: Record<string, unknown>, key: string): unknown[] {
  return Array.isArray(parsed[key]) ? (parsed[key] as unknown[]) : [];
}

/** 解析 .yuna/agent.json 文本（不抛出：损坏走 quarantine 分支） */
export function parseWorkspaceAgentJson(
  text: string,
): WorkspaceAgentJsonParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, quarantined: true, slice: emptySlice() };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    // info 顶层非对象（数组/原始值）按损坏语义隔离，防下游键访问歧义
    return { ok: false, quarantined: true, slice: emptySlice() };
  }
  const rec = parsed as Record<string, unknown>;
  return {
    ok: true,
    quarantined: false,
    slice: {
      rules: pickArray(rec, 'rules'),
      skills: pickArray(rec, 'skills'),
      subagents: pickArray(rec, 'subagents'),
    },
  };
}
