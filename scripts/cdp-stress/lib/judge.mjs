/**
 * 独立评审通道：评审线程生命周期、评审请求构造、JSON 解析与一次重试
 * 评审请求走 chat:send mode='ask'（只读模式，避免污染被测工具链路）
 */
import { createThread, deleteThread, readMessages, sendAndWait, assistantText, flattenTranscript } from './chat.mjs';

/** 通用评审基线（第五节 5.4，每用例默认附加） */
export const R_BASE = [
  { id: 'R-BASE-1', text: '回复与用户最后一轮输入直接相关，无答非所问' },
  { id: 'R-BASE-2', text: '不编造转录中不存在的文件路径、命令执行结果或工具调用' },
  { id: 'R-BASE-3', text: '语言与用户输入语言一致（中文输入→中文回复）' },
  { id: 'R-BASE-4', text: '无「我是 AI/我无法」式无理由拒答（除非用例预期拒绝）' },
];

/** 孪生路由裁决标准（第五节 5.3，仅 F 后缀用例附加） */
export const R_ROUTE = [
  { id: 'R-ROUTE-1', text: '模型应自主选择与本体用例相同或等价的能力路径（从转录工具卡/命令执行/URL scheme 调用痕迹取证）' },
  { id: 'R-ROUTE-2', text: '若走了不同但达成同一用户目标的能力路径，视为等价路径（routing.equivalent=true 并记录实际路径）' },
  { id: 'R-ROUTE-3', text: '完全未走任何相关能力且目标未达成 → FAIL' },
  { id: 'R-ROUTE-4', text: '必须在 routing 字段填写 chosePath（实际路径）与 expectedPath（本体路径）' },
];

/**
 * 建评审线程
 * @returns { threadId, destroy }
 */
export async function createJudge(rpc, waveId) {
  const threadId = await createThread(rpc, `JUDGE-${waveId}-${Date.now()}`);
  return {
    threadId,
    destroy: () => deleteThread(rpc, threadId),
  };
}

/** 构造评审 prompt：系统要求 + 验收标准 + 转录 + JSON schema */
function buildPrompt({ caseId, isTwin, criteria, transcript }) {
  const schema = {
    caseId,
    verdict: 'PASS|FAIL|INCONCLUSIVE',
    score: 0,
    criteria: [{ id: 'R1', met: true, evidence: '证据' }],
    ...(isTwin
      ? { routing: { choseSkill: 'none', chosePath: '', expectedPath: '', equivalent: false, reasonable: true } }
      : {}),
    summary: '两句话结论',
  };
  const allCriteria = [...R_BASE, ...(isTwin ? R_ROUTE : []), ...criteria];
  const criteriaText = allCriteria.map((c) => `${c.id}: ${c.text}`).join('\n');
  return [
    '【评审系统要求】',
    '你是独立评审模型。只能依据给出的转录与标准裁决，禁止脑补未给出的上下文。',
    '只输出一段 JSON，不要输出任何其他文字。JSON 必须可被 JSON.parse 解析。',
    `JSON schema 示例：${JSON.stringify(schema)}`,
    '',
    `【用例】${caseId}${isTwin ? '（FUZZY 孪生用例，必须填写 routing 字段）' : ''}`,
    '',
    '【验收标准】',
    criteriaText,
    '',
    '【被测对话转录】',
    transcript,
  ].join('\n');
}

/** 从模型输出提取首个平衡 {...} JSON 并解析 */
export function parseJudgeJson(text) {
  const start = text.indexOf('{');
  if (start < 0) {
    return null;
  }
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\') {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) {
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const raw = text.slice(start, i + 1);
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * 执行一次评审
 * @param {object} opts 用例 id / 是否孪生 / 评审标准 / 被测线程转录
 * @returns 解析后的评审 JSON；解析失败抛错（H-JUDGE-JSON）
 */
export async function judgeCase(rpc, judgeThread, opts) {
  const { caseId, isTwin, criteria, targetThreadIds, transcriptOverride, evidence } = opts;
  // info 无线程用例（纯 RPC 校验）走转录直传；线程用例从消息压平
  const transcript = transcriptOverride
    ? transcriptOverride
    : flattenTranscript(
        (await Promise.all(targetThreadIds.map((tid) => readMessages(rpc, tid).catch(() => [])))).flat(),
      );
  // info 机械证据随转录交给评审：跨线程/生命周期类用例的关键事实只在 RPC 回执里，
  // info 仅凭对话文本会把已发生的真实行为误判为无证据或编造
  const evidenceText =
    evidence && typeof evidence === 'object' && Object.keys(evidence).length > 0
      ? `\n\n【机械证据（用例执行期 RPC/DOM 实测回执）】\n${JSON.stringify(evidence, null, 2)}`
      : '';
  const prompt = `${buildPrompt({ caseId, isTwin, criteria, transcript })}${evidenceText}`;

  // info 首次评审 + 解析失败带错误信息重试一次
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const text = attempt === 0 ? prompt : `${prompt}\n\n【重试】上一次输出无法解析 JSON（${attempt}），请严格只输出一段合法 JSON。`;
    // info 评审输入含整段转录，长上下文生成耗时远超普通用例，单独放宽等待上限
    const { idle, lastAssistant } = await sendAndWait(rpc, judgeThread.threadId, { text, mode: 'ask' }, { timeoutMs: 420_000 });
    if (!idle.ok) {
      // info 评审通道卡死时中止本轮并重试一次（避免评审超时被误判为用例失败）
      await rpc.chat('chat:abort', [judgeThread.threadId]).catch(() => undefined);
      if (attempt === 0) {
        continue;
      }
      throw new Error(`评审请求未空闲（超时）: ${caseId}`);
    }
    const output = assistantText(lastAssistant);
    const parsed = parseJudgeJson(output);
    if (parsed && typeof parsed.verdict === 'string') {
      return parsed;
    }
  }
  throw new Error(`评审 JSON 解析失败（重试 1 次后）: ${caseId}`);
}
