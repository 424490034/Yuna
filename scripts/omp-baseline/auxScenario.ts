/** S6 辅助服务场景：judge 开关/超时/失败三路径 + 记忆关闭路径，只记录真实结果。 */
import type { ScenarioDefinition, ScenarioDeps, ScenarioOutcome } from './scenarios';
import type { ToolCallCounts } from './metrics';
import { writeMemoryFixture } from './memoryFixture';
import { countToolCalls } from './metrics';

/** 单条辅助路径采集结果。 */
interface AuxPathResult {
  /** 路径名 */
  path: string;
  /** 场景结论 */
  status: 'pass' | 'warn' | 'fail';
  /** 真实耗时（毫秒） */
  durationMs: number;
  /** 探针实际收到请求数 */
  probeHits: number;
  /** 工具调用计数 */
  toolCalls: ToolCallCounts;
  /** 回复摘要 */
  replyPreview: string;
}

/** 辅助策略写入形状。 */
interface AuxPolicy {
  judge: 'allow' | 'off';
  auxiliary: 'allow' | 'off';
}

/** 截断回复摘要。 */
function preview(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** 设置辅助服务策略。 */
async function setAuxPolicy(deps: ScenarioDeps, policy: AuxPolicy): Promise<void> {
  await deps.setSettings('agent.auxiliaryModelPolicy', policy);
}

/** 执行一条辅助路径并采集真实结果。 */
async function runPath(input: {
  deps: ScenarioDeps;
  name: string;
  judgePolicy: 'allow' | 'off';
  probeMode: 'ok' | 'fail' | 'stall';
  prompt: string;
  timeoutMs: number;
  expectIncludes?: string;
}): Promise<AuxPathResult> {
  const probe = input.deps.auxProbe;
  probe?.resetHits();
  probe?.setMode(input.probeMode);
  await setAuxPolicy(input.deps, {
    judge: input.judgePolicy,
    auxiliary: input.judgePolicy,
  });
  const startedAt = Date.now();
  let reply = '';
  let status: AuxPathResult['status'] = 'pass';
  try {
    reply = await input.deps.sendAndWait(input.prompt, 'agent', input.timeoutMs);
    if (!reply.trim() || (input.expectIncludes && !reply.includes(input.expectIncludes))) {
      status = 'fail';
    }
  } catch (error) {
    status = 'fail';
    reply = error instanceof Error ? error.message : String(error);
  }
  return {
    path: input.name,
    status,
    durationMs: Date.now() - startedAt,
    probeHits: probe?.hits() ?? 0,
    toolCalls: countToolCalls(await input.deps.readMessages()),
    replyPreview: preview(reply),
  };
}

/** 生成 S6 辅助服务场景。 */
export function createAuxServiceScenario(): ScenarioDefinition {
  return {
    id: 'auxservice',
    title: '辅助服务开关/超时/失败三路径',
    run: async (deps: ScenarioDeps): Promise<ScenarioOutcome> => {
      if (!deps.auxProbe) {
        return {
          status: 'fail',
          reply: '',
          note: '辅助服务探针未启动：调试 userData 缺少 yuanx-providers.json 或端口未准备',
        };
      }
      const results: AuxPathResult[] = [];
      const findPrompt =
        '必须调用 find 工具一次，不要使用 grep/glob/read/bash。query 逐字使用「语义检索辅助判官路径占位语」，' +
        'grep_keywords 使用空数组，max_results 使用 3。调用后只回复 find 结果的第一行。';
      try {
        // info 记忆召回只在线程首轮发生：先跑记忆关闭路径，再在同一线程跑 judge 三路径
        const memoryMarker = `OMP-AUX-VALUE-${Date.now()}`;
        const cleanup = writeMemoryFixture(deps.workspaceRoot, memoryMarker);
        try {
          results.push(
            await runPath({
              deps,
              name: 'memory-off',
              judgePolicy: 'off',
              probeMode: 'ok',
              prompt: '只根据相关记忆回答 OMP-AUX-MARK 的值，只回复该值。',
              timeoutMs: 180_000,
              expectIncludes: memoryMarker,
            }),
          );
        } finally {
          cleanup();
        }
        await deps.setSettings('find.enabled', 'on');
        await deps.setSettings('find.judgeModel', deps.auxProbe.entryId);
        results.push(
          await runPath({
            deps,
            name: 'judge-off',
            judgePolicy: 'off',
            probeMode: 'ok',
            prompt: findPrompt,
            timeoutMs: 180_000,
          }),
        );
        results.push(
          await runPath({
            deps,
            name: 'judge-fail',
            judgePolicy: 'allow',
            probeMode: 'fail',
            prompt: findPrompt,
            timeoutMs: 180_000,
          }),
        );
        results.push(
          await runPath({
            deps,
            name: 'judge-timeout',
            judgePolicy: 'allow',
            probeMode: 'stall',
            prompt: findPrompt,
            timeoutMs: 240_000,
          }),
        );
      } finally {
        deps.auxProbe.setMode('ok');
        await deps.setSettings('find.enabled', 'auto');
        await deps.setSettings('find.judgeModel', '');
        await setAuxPolicy(deps, { judge: 'allow', auxiliary: 'allow' });
      }
      const failed = results.filter((item) => item.status === 'fail');
      const notes = results
        .map(
          (item) =>
            `${item.path}:${item.status},${item.durationMs}ms,hits=${item.probeHits},` +
            `tools=${JSON.stringify(item.toolCalls)},reply=${item.replyPreview}`,
        )
        .join(' | ');
      return {
        status: failed.length === 0 ? 'pass' : 'warn',
        reply: results.map((item) => item.replyPreview).join(' | '),
        note: notes,
      };
    },
  };
}
