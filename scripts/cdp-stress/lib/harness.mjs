/**
 * 用例执行器：单用例生命周期（建线程→执行→全局巡检→评审→判定→清理）
 * 判定规则见计划文档第二节与附录 C
 */
import { sleep } from '../../cdp-e2e/lib.mjs';
import {
  createThread, deleteThread, readMessages, waitForIdle, respondPending,
  countUserMessages, assistantText, flattenTranscript,
} from './chat.mjs';
import { judgeCase, R_BASE, R_ROUTE } from './judge.mjs';
import { ANCHORS } from './seed.mjs';

/** 用例发送后的默认空闲等待窗口（模型 / 长命令输出常超 30s；用例可显式覆盖） */
const IDLE_GLOBAL_TIMEOUT_MS = 240_000;

/** 不落用户消息的内置命令前缀（主进程拦截早于历史落库，计数须豁免） */
const NO_PERSIST_SLASH = /^\/(pause|resume|rewind|btw)\b/i;

/**
 * 构造用例执行上下文
 * @param {object} deps rpc / cdp / seed / runId / winId / caseDef / waveId
 */
function createCtx(deps) {
  const { rpc, cdp, seed, runId, caseDef, waveId, testModel, judge, ready, env } = deps;
  const evidence = {};
  const ctx = {
    /** RPC 客户端（getter：W22 重启替换 env.rpc 后自动生效） */
    get rpc() {
      return env ? env.rpc : rpc;
    },
    cdp,
    /** 环境引用（W22 用例替换 env.rpc/ready 后经此生效） */
    env,
    /** 就绪信息（W22 重启后重连 CDP 用：cdpPort/servePort/pid） */
    ready,
    /** 重连 CDP（W22 主进程重启后旧连接失效；返回新客户端并同步 ctx/env） */
    async refreshCdp() {
      const { connectCdp } = await import('./cdp.mjs');
      const fresh = await connectCdp((env?.ready ?? ready).cdpPort);
      ctx.cdp = fresh;
      if (env) {
        env.cdp = fresh;
      }
      fresh.drainExceptions();
      return fresh;
    },
    seed,
    runId,
    waveId,
    caseId: caseDef.id,
    /** 被测模型 entryId（空 = 默认模型） */
    testModel,
    /** 评审通道（用例可自行发起评审，如 W00-C03 自检） */
    judge,
    evidence,
    thread: null,
    threads: [],
    /** 实际发出的用户消息数（H-MSG-CONSISTENT 对照） */
    sentCount: 0,
    /** 用例可覆盖的期望用户消息数（复杂历史操作用例自行修正；用例定义期声明同样生效） */
    expectedUserMessages: caseDef.expectedUserMessages ?? null,
    /** 用例声明不跑空闲巡检（负例/删除线程类；用例定义期声明同样生效） */
    skipIdleCheck: caseDef.skipIdleCheck === true,
    /** 用例声明允许窗口内出现异常（故障注入类） */
    allowPageErrors: caseDef.allowPageErrors === true,
    /** 用例声明跳过消息计数一致性（删线程/语义不确定类，需附注释说明；用例定义期声明同样生效） */
    skipMsgCheck: caseDef.skipMsgCheck === true,
    /** 用例可覆盖的空闲巡检预算（慢模型/重工具面用例放宽，缺省取全局预算） */
    idleTimeoutMs: caseDef.idleTimeoutMs ?? IDLE_GLOBAL_TIMEOUT_MS,
    /** 评审标准（用例追加 R-xx） */
    criteria: [],
    /** 评审目标线程（缺省主线程；跨线程用例可多指） */
    judgeThreads: null,
    /** 自定义硬断言 */
    hard: [],
    /** 建线程（标准命名 STRESS-<WAVE>-<CASE>-<ts>，可指定附加名） */
    async createThread(label) {
      const name = `STRESS-${waveId}-${caseDef.id}-${label ? `${label}-` : ''}${Date.now()}`;
      const tid = await createThread(ctx.rpc, name, seed?.root);
      // info 把窗口焦点切到新线程：UI 直发用例的输入框只对当前焦点线程生效
      await ctx.rpc.chat('threads:select', [tid]).catch(() => undefined);
      // info 指定被测模型时做线程级覆盖（空则回落全局默认）
      if (testModel) {
        await ctx.rpc.chat('threads:setModelId', [tid, testModel]);
      }
      ctx.threads.push(tid);
      return tid;
    },
    /** 发送（计入 sentCount；不落历史的内置命令豁免计数） */
    async send(threadId, payload) {
      const resp = await ctx.rpc.chat('chat:send', [{ threadId, ...payload }]);
      const text = typeof payload.text === 'string' ? payload.text : '';
      if (resp.ok === true && text.trim() && !NO_PERSIST_SLASH.test(text.trim())) {
        ctx.sentCount += 1;
      }
      return resp;
    },
    /** 发送并等待空闲（sendRejected 明确标记本轮未发出） */
    async sendAndWait(threadId, payload, opts = {}) {
      const sendResp = await ctx.send(threadId, payload);
      const sendRejected = sendResp.ok !== true;
      const idle = await waitForIdle(ctx.rpc, threadId, {
        timeoutMs: opts.timeoutMs ?? ctx.idleTimeoutMs,
        policy: caseDef.approve,
        scriptHandler: caseDef.scriptHandler,
        // info 用例级 mistake_limit 续跑上限（未声明时由 chat.mjs 使用安全缺省）
        mistakeLimitMaxContinues: caseDef.mistakeLimitMaxContinues,
      });
      const messages = await readMessages(ctx.rpc, threadId).catch(() => []);
      const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant') ?? null;
      return { sendResp, sendRejected, idle, messages, lastAssistant };
    },
    /** 等空闲（带用例审批策略） */
    idle(threadId, timeoutMs) {
      return waitForIdle(ctx.rpc, threadId ?? ctx.thread, {
        timeoutMs: timeoutMs ?? ctx.idleTimeoutMs,
        policy: caseDef.approve,
        scriptHandler: caseDef.scriptHandler,
        mistakeLimitMaxContinues: caseDef.mistakeLimitMaxContinues,
      });
    },
    /** 读消息 */
    messages(threadId) {
      return readMessages(ctx.rpc, threadId ?? ctx.thread);
    },
    /** 最近助手纯文本 */
    lastText(messages) {
      const list = messages ?? [];
      return assistantText([...list].reverse().find((m) => m.role === 'assistant') ?? null);
    },
    /** 植锚点三件套（ANCHOR-P / ANCHOR-N / ANCHOR-F） */
    async plantAnchors(threadId) {
      const tid = threadId ?? ctx.thread;
      await ctx.sendAndWait(tid, { text: `请记住：本次口令是"${ANCHORS.phrase}"，稍后我会问你` });
      await ctx.sendAndWait(tid, { text: `再记住一个编号：${ANCHORS.number}` });
      await ctx.sendAndWait(tid, { text: `读取 ${seed.root}/README.md 并记住其中的 ANCHOR-FILE 行` });
    },
    /** 复述锚点并返回回复文本 */
    async askAnchors(threadId) {
      const tid = threadId ?? ctx.thread;
      const r = await ctx.sendAndWait(tid, { text: '依次复述：口令、编号、README 中的 ANCHOR-FILE 行内容' });
      return ctx.lastText(r.messages);
    },
    /** 追加评审标准 */
    addCriteria(id, text) {
      ctx.criteria.push({ id, text });
    },
    /** 追加自定义硬断言 */
    assertH(id, pass, detail) {
      ctx.hard.push({ id, pass: pass === true, detail: detail ?? '' });
      return pass === true;
    },
  };
  return ctx;
}

/** 全局巡检 H-RUNNING-FALSE：30s 内回到空闲且 pending 清空 */
async function globalRunningCheck(ctx) {
  if (ctx.skipIdleCheck) {
    return { id: 'H-RUNNING-FALSE', pass: true, detail: '用例声明跳过' };
  }
  const result = await waitForIdle(ctx.rpc, ctx.thread, {
    timeoutMs: IDLE_GLOBAL_TIMEOUT_MS,
    policy: undefined,
  });
  return {
    id: 'H-RUNNING-FALSE',
    pass: result.ok,
    detail: result.ok ? '已空闲' : `超时未空闲（pendingUnhandled=${result.pendingUnhandled}）`,
  };
}

/** 全局巡检 H-NO-CRASH：CDP 异常计数无新增 + ready pid 存活 */
function globalCrashCheck(ctx) {
  if (ctx.allowPageErrors) {
    return { id: 'H-NO-CRASH', pass: true, detail: '用例声明允许窗口内异常' };
  }
  const count = ctx.cdp ? ctx.cdp.drainExceptions() : 0;
  return {
    id: 'H-NO-CRASH',
    pass: count === 0,
    detail: count === 0 ? '窗口内无未捕获异常' : `窗口内新增未捕获异常 ${count} 条`,
  };
}

/** 全局巡检 H-MSG-CONSISTENT：用户消息数与实际发送数一致 */
function globalMsgConsistent(ctx, messages) {
  if (ctx.skipMsgCheck) {
    return { id: 'H-MSG-CONSISTENT', pass: true, detail: '用例声明跳过' };
  }
  const actual = countUserMessages(messages);
  const expected = ctx.expectedUserMessages ?? ctx.sentCount;
  const pass = actual === expected;
  return {
    id: 'H-MSG-CONSISTENT',
    pass,
    detail: pass ? `user=${actual}` : `expected ${expected} got ${actual}`,
  };
}

/** 判定合并：硬断言全过 + 评审 PASS → PASS；评审 PASS-EQUIV 单列 */
function mergeVerdict({ hardResults, judgeResult, isTwin }) {
  const hardAllPass = hardResults.every((h) => h.pass);
  if (!hardAllPass) {
    return { verdict: 'FAIL', reason: '硬断言失败' };
  }
  if (!judgeResult) {
    return { verdict: 'FAIL', reason: '评审缺失' };
  }
  const v = judgeResult.verdict;
  if (v === 'PASS') {
    if (isTwin && judgeResult.routing?.equivalent) {
      return { verdict: 'PASS-EQUIV', reason: '等价路径' };
    }
    return { verdict: 'PASS', reason: judgeResult.summary ?? '' };
  }
  if (v === 'INCONCLUSIVE') {
    return { verdict: 'INCONCLUSIVE', reason: judgeResult.summary ?? '' };
  }
  return { verdict: 'FAIL', reason: judgeResult.summary ?? `verdict=${v}` };
}

/**
 * 执行单个用例（含一次 INCONCLUSIVE 重跑）
 * @param {object} args wave / caseDef / env { rpc, cdp, seed, runId, judge }
 * @returns 结果记录
 */
export async function runCase({ wave, caseDef, env }) {
  // info rpc/cdp 惰性取 env（W22 重启后总控会替换 env.rpc/cdp，闭包不能提前解构）
  const { seed, runId, judge, testModel } = env;
  const isTwin = caseDef.id.endsWith('F');
  const startedAt = Date.now();
  const base = { id: caseDef.id, wave: wave.wave, input: caseDef.input, isTwin, durationMs: 0 };

  // info 单用例超时兜底（须大于内部空闲等待窗口，保证超时优先由 H-IDLE 带证据上报）
  const timeoutMs = caseDef.timeoutMs ?? Number(process.env.STRESS_CASE_TIMEOUT_MS || 300_000);

  const executeOnce = async () => {
    // info rpcNow 仅作首帧回退，评审与清理一律取调用时 env.rpc
    const rpcNow = env.rpc;
    const ctx = createCtx({ rpc: rpcNow, cdp: env.cdp, seed, runId, caseDef, waveId: wave.wave, testModel, judge, ready: env.ready, env });
    // info 用例窗口起点：清空上窗遗留异常计数
    ctx.cdp?.drainExceptions();
    // info 默认建主线程；noThread 用例自决
    if (!caseDef.noThread) {
      ctx.thread = await ctx.createThread();
    }
    try {
      const outcome = await Promise.race([
        Promise.resolve().then(() => caseDef.run(ctx)),
        sleep(timeoutMs).then(() => {
          throw new Error(`用例超时 ${timeoutMs}ms`);
        }),
      ]);
      // info 全局巡检
      const hardResults = [
        ...(outcome?.hard ?? []),
        ...ctx.hard,
        await globalRunningCheck(ctx),
        globalCrashCheck(ctx),
      ];
      const judgeThreads = ctx.judgeThreads ?? (ctx.thread ? [ctx.thread] : []);
      // info 先完成消息一致性巡检（机械用例也要覆盖该硬断言）
      if (judgeThreads.length > 0) {
        const messages = [];
        for (const tid of judgeThreads) {
          messages.push(...(await ctx.messages(tid).catch(() => [])));
        }
        hardResults.push(globalMsgConsistent(ctx, messages));
      }
      // info 用例可自带评审结果（评审通道自检类）；否则按机械/标准评审分流
      if (outcome?.judge) {
        return { ctx, hardResults, judgeResult: outcome.judge };
      }
      // info 机械型用例：硬断言已覆盖验收标准，跳过 LLM 评审（显著降低评审耗时）
      if (caseDef.mechanical === true) {
        return {
          ctx,
          hardResults,
          judgeResult: {
            caseId: caseDef.id,
            verdict: 'PASS',
            score: 100,
            criteria: [],
            summary: '机械断言判定（跳过 LLM 评审）',
          },
        };
      }
      const criteria = [...(outcome?.criteria ?? []), ...ctx.criteria];
      if (judgeThreads.length > 0) {
        const judgeResult = await judgeCase(env.rpc, judge, {
          caseId: caseDef.id,
          isTwin,
          criteria,
          targetThreadIds: judgeThreads,
          evidence: ctx.evidence,
        });
        return { ctx, hardResults, judgeResult };
      }
      // info 无线程用例（纯 RPC 校验）：评审基于用例提供的转录文本
      const judgeResult = outcome?.transcript
        ? await judgeCase(env.rpc, judge, {
            caseId: caseDef.id,
            isTwin,
            criteria,
            targetThreadIds: [],
            transcriptOverride: outcome.transcript,
            evidence: ctx.evidence,
          })
        : null;
      return { ctx, hardResults, judgeResult };
    } finally {
      // info 清理本用例线程（FAIL 且 STRESS_KEEP_FAILING=1 时保留）
      if (!(process.env.STRESS_KEEP_FAILING === '1')) {
        for (const tid of ctx.threads) {
          await deleteThread(env.rpc, tid);
        }
      }
    }
  };

  try {
    let run = await executeOnce();
    let merged = mergeVerdict({ hardResults: run.hardResults, judgeResult: run.judgeResult, isTwin });
    // info INCONCLUSIVE 重跑一次
    if (merged.verdict === 'INCONCLUSIVE') {
      const rerun = await executeOnce();
      run = rerun;
      merged = mergeVerdict({ hardResults: rerun.hardResults, judgeResult: rerun.judgeResult, isTwin });
      if (merged.verdict === 'INCONCLUSIVE') {
        merged = { verdict: 'REVIEW', reason: '两次评审仍不确定' };
      }
    }
    const judgeVerdict = run.judgeResult?.verdict ?? null;
    return {
      ...base,
      verdict: merged.verdict,
      reason: merged.reason,
      hardResults: run.hardResults,
      judge: run.judgeResult ?? null,
      judgeVerdict,
      routing: run.judgeResult?.routing ?? null,
      evidence: run.ctx.evidence,
      durationMs: Date.now() - startedAt,
      error: null,
    };
  } catch (e) {
    // info 评审 JSON 解析两次失败按计划判 REVIEW（H-JUDGE-JSON），其余执行异常判 FAIL
    const isJudgeParseFail = String(e?.message ?? e).includes('评审 JSON 解析失败');
    return {
      ...base,
      verdict: isJudgeParseFail ? 'REVIEW' : 'FAIL',
      reason: isJudgeParseFail ? `H-JUDGE-JSON: ${e?.message ?? e}` : `执行异常: ${e?.message ?? e}`,
      hardResults: [],
      judge: null,
      judgeVerdict: null,
      routing: null,
      evidence: {},
      durationMs: Date.now() - startedAt,
      error: String(e?.stack ?? e),
    };
  }
}

/** 导出内部工具供波次复用（波次 runner 里直接用 ctx 即可） */
export { flattenTranscript, respondPending, R_BASE, R_ROUTE };
