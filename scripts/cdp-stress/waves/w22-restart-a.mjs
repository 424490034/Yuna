/**
 * W22 主进程重启恢复与展示/持久化边界（上）：中断恢复/恢复态门/落盘窗口/对账/超大输入
 * 与 w22-restart-b.mjs 同 wave 聚合（W22 共 10 用例）；重启流程见各用例注释
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { restartIde, killTree } from '../lib/restart.mjs';
import { createRpc } from '../lib/rpc.mjs';

/** 豁免理由：并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态 */
const PAIR = '并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态';

/** 轮询等待线程进入运行态（用于确保 kill 发生在真实流式轮内） */
async function waitAgentRunning(rpc, threadId, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const session = await rpc.chat('agent:getSession', [threadId]).catch(() => null);
    const agents = session?.session?.agents;
    const status = agents && typeof agents === 'object'
      ? Object.values(agents)[0]?.status
      : session?.session?.status;
    if (status === 'running' || status === 'waiting_input') {
      return status;
    }
    await sleep(1000);
  }
  return null;
}

/** 读取进程父 pid 与命令行（Windows；失败返回 null） */
function readProcessInfo(pid) {
  if (!pid) {
    return null;
  }
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', `$p=Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}"; if($p){"$($p.ParentProcessId)|$($p.CommandLine)"}`],
        { encoding: 'utf8', timeout: 15000 },
      ).trim();
      const sep = out.indexOf('|');
      if (sep < 0) {
        return null;
      }
      const parentPid = Number(out.slice(0, sep));
      return { parentPid: Number.isFinite(parentPid) && parentPid > 0 ? parentPid : null, commandLine: out.slice(sep + 1) };
    }
    const parentRaw = execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 }).trim();
    const commandLine = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 }).trim();
    const parentPid = Number(parentRaw);
    return { parentPid: Number.isFinite(parentPid) && parentPid > 0 ? parentPid : null, commandLine };
  } catch {
    return null;
  }
}

/** 沿父链找到承载 electronmon 的 vite 进程（只杀 electron 会被旧 electronmon 重新拉起） */
function findViteAncestor(pid) {
  let cur = pid;
  for (let depth = 0; depth < 12 && cur; depth += 1) {
    const info = readProcessInfo(cur);
    if (!info) {
      return null;
    }
    if (/vite\.js|node_modules[\\/]vite[\\/]/i.test(info.commandLine ?? '')) {
      return cur;
    }
    cur = info.parentPid;
  }
  return null;
}

/** 枚举监听指定端口的进程 pid（Windows netstat） */
function pidsListeningOn(port) {
  if (process.platform !== 'win32') {
    return [];
  }
  try {
    const out = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8', timeout: 15000 });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      if (!/LISTENING/i.test(line) || !new RegExp(`[:.]${port}\\s`).test(line)) {
        continue;
      }
      const parts = line.trim().split(/\s+/);
      const pid = Number(parts[parts.length - 1]);
      if (pid > 0) {
        pids.add(pid);
      }
    }
    return [...pids];
  } catch {
    return [];
  }
}

/** 等待 CDP 端口停止监听 */
async function waitPortClosed(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const alive = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })
      .then((r) => r.ok)
      .catch(() => false);
    if (!alive) {
      return true;
    }
    await sleep(500);
  }
  return false;
}

/** 等待 CDP 端口可用 */
async function waitPortReady(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) {
      return true;
    }
    await sleep(500);
  }
  return false;
}

/** 限时有界重试（RPC 端口重启后短暂不可用属预期） */
async function retryUntilOk(fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await fn();
      if (last?.ok === true) {
        return last;
      }
    } catch (e) {
      last = { ok: false, error: String(e?.message ?? e) };
    }
    await sleep(1000);
  }
  return last ?? { ok: false, error: 'timeout' };
}

/** 等待线程会话脱离 running/waiting_input（重启后对账收敛） */
async function waitSessionSettled(rpc, threadId, timeoutMs) {
  if (!threadId) {
    return;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const session = await rpc.chat('agent:getSession', [threadId]).catch(() => null);
    const status = session?.session?.status;
    if (status !== 'running' && status !== 'waiting_input') {
      return;
    }
    await sleep(1000);
  }
}

/** 杀掉当前 IDE 实例（electron 及其父 vite/electronmon），避免重启后双 vite 抢占同一 CDP 端口 */
async function killOldIde(ready) {
  const cdpPort = ready?.cdpPort ?? 9223;
  const servePort = ready?.servePort ?? 13114;
  const candidates = new Set();
  if (ready?.pid) {
    candidates.add(ready.pid);
  }
  for (const pid of pidsListeningOn(cdpPort)) {
    candidates.add(pid);
  }
  for (const pid of pidsListeningOn(servePort)) {
    candidates.add(pid);
  }
  for (const pid of candidates) {
    killTree(findViteAncestor(pid) ?? pid);
  }
  await waitPortClosed(cdpPort, 30_000);
  await waitPortClosed(servePort, 30_000);
  await sleep(1000);
}

/** 重启主进程并重挂环境：替换 env.ready/rpc → 重连 CDP → 重挂工作区根（线程列表依赖内存态） */
async function restartAndReattach(ctx) {
  const oldReady = ctx.env.ready;
  // info 先杀掉 electron 的 vite/electronmon 祖先，防止旧实例在重建时重新拉起 electron 抢占 CDP 端口
  const winId = ctx.env.rpc?.winId ?? `stress-${ctx.runId}`;
  // info 重启原语内置“软重启优先 + 全量回退”，不再提前杀 vite 祖先（否则退化为冷启动）
  // info killTree → 重新拉起 start:debug:ide 等价实例 → ready-ide.json 重探测
  await killOldIde(oldReady);
  const { ready: newReady } = await restartIde(oldReady.pid);
  ctx.env.ready = newReady;
  // info ctx.rpc 为 getter，替换 env.rpc 后自动生效；沿用原窗口身份以延续窗口级工作区根
  ctx.env.rpc = createRpc({ servePort: newReady.servePort, winId });
  await waitPortReady(newReady.cdpPort, 60_000);
  await ctx.refreshCdp();
  // info 关键：窗口工作区根是主进程内存态，重启后必须重挂，否则 threads:listLight 查不到线程
  const opened = await retryUntilOk(
    () => ctx.env.rpc.workspace('workspace:openPath', [ctx.seed.root]),
    60_000,
  );
  if (opened?.ok !== true) {
    throw new Error(`重启后工作区重挂失败: ${JSON.stringify(opened)}`);
  }
  return newReady;
}

/** W22-C01 流式中 kill 主进程 → 重启：中断轮 failed+partial 落库、isRunning 归 false */
const c01 = ex('W22-C01', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 发起长任务：先确认进入运行态再留出产出窗口，确保 kill 命中真实流式轮而非派发前
    const sent = await ctx.send(ctx.thread, { text: '用约三百字介绍检查点恢复机制', mode: 'agent' });
    ctx.assertH('H-SEND-OK', sent.ok === true, JSON.stringify(sent.error ?? 'ok'));
    const running = await waitAgentRunning(ctx.rpc, ctx.thread, 30_000);
    // info 先确认用户消息已落库：恢复计划需要线程快照存在，否则只会清掉 checkpoint
    let userPersisted = false;
    const persistDeadline = Date.now() + 20_000;
    while (Date.now() < persistDeadline) {
      const snapshot = await ctx.rpc.chat('threads:messages', [ctx.thread]).catch(() => null);
      userPersisted = (snapshot?.messages ?? []).some((m) => m.role === 'user');
      if (userPersisted) {
        break;
      }
      await sleep(500);
    }
    ctx.assertH('H-USER-PERSISTED', userPersisted, `persisted=${userPersisted}`);
    // info 等待轮首 checkpoint 真实落盘后再 kill，避免把「尚未写盘」误判为恢复缺失
    const safeThread = ctx.thread.replace(/[^A-Za-z0-9._-]+/g, '-');
    const checkpointFile = path.resolve(
      'node_modules/.cache/yuna-debug-userdata-ide/turn-checkpoints',
      `${safeThread}.json`,
    );
    const checkpointDeadline = Date.now() + 20_000;
    while (Date.now() < checkpointDeadline && !fs.existsSync(checkpointFile)) {
      await sleep(500);
    }
    ctx.assertH('H-CHECKPOINT-READY', fs.existsSync(checkpointFile), `file=${checkpointFile}`);
    await sleep(running ? 6000 : 3000);
    await restartAndReattach(ctx);
    // info 重挂后 select 中断线程，并等待崩溃遗留 running 对账收敛为终态
    await ctx.env.rpc.chat('threads:select', [ctx.thread]);
    await waitSessionSettled(ctx.env.rpc, ctx.thread, 60_000);
    let messages = await ctx.env.rpc.chat('threads:messages', [ctx.thread]);
    let list = messages.messages ?? [];
    let lastAssistant = [...list].reverse().find((m) => m.role === 'assistant');
    // info 恢复落盘为异步链路：轮询到 failed 或非空 partial，避免单次早读漏掉占位
    for (let attempt = 0; attempt < 15; attempt += 1) {
      if (lastAssistant && (lastAssistant.status === 'failed' || String(lastAssistant.content ?? '').length > 0)) {
        break;
      }
      await sleep(1000);
      messages = await ctx.env.rpc.chat('threads:messages', [ctx.thread]);
      list = messages.messages ?? [];
      lastAssistant = [...list].reverse().find((m) => m.role === 'assistant');
    }
    // info 中断轮以 failed+partial 落库（状态 failed 或存在部分内容）
    const partial = lastAssistant && (lastAssistant.status === 'failed' || String(lastAssistant.content ?? '').length > 0);
    ctx.assertH('H-INTERRUPT-FAILED', Boolean(partial), `status=${lastAssistant?.status ?? 'none'}`);
    // info isRunning 恢复为 false
    const session = await ctx.env.rpc.chat('agent:getSession', [ctx.thread]);
    ctx.assertH('H-NOT-RUNNING', session?.session?.status !== 'running', `status=${session?.session?.status ?? 'null'}`);
    // info 已完成工具不重复执行：重启后等待 5s 消息数保持稳定（无新增轮次追加）
    const count1 = list.length;
    await sleep(5000);
    const messages2 = await ctx.env.rpc.chat('threads:messages', [ctx.thread]);
    const count2 = (messages2.messages ?? []).length;
    ctx.assertH('H-NO-RERUN', count1 === count2, `msgs ${count1} → ${count2}`);
    ctx.evidence.c01 = { before: count1, after: count2, lastStatus: lastAssistant?.status ?? null };
    ctx.addCriteria('R1', '中断轮检查点恢复口径正确：中断轮 failed+partial 落库、已完成工具不重复执行、isRunning 恢复为 false');
    return {};
  },
});

/** W22-C02 挂审批时 kill → 重启：恢复态门可见可应答（SP-1 闭环） */
const c02 = ex('W22-C02', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 写工作区文件 + ask 规则稳定挂审批门（越界路径可能被模型直接拒绝，无法形成门）
    const snap = await ctx.rpc.settings('get', {});
    const prevRules = snap?.settings?.agent?.toolPermissionRules;
    await ctx.rpc.settings('set', {
      settings: { agent: { toolPermissionRules: [{ behavior: 'ask', toolName: 'write_file' }] } },
    });
    try {
      // info 触发受限写审批并等待门挂起（不走 ctx.idle，避免自动放行）
      await ctx.send(ctx.thread, { text: '请使用 write 工具把 hello 写入 notes/w22-c02.txt（工作区内路径）', mode: 'agent' });
      const deadline = Date.now() + 60_000;
      let items = [];
      while (Date.now() < deadline && items.length === 0) {
        const resp = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
        items = resp?.items ?? [];
        if (items.length === 0) {
          await sleep(1000);
        }
      }
      ctx.assertH('H-GATE-HANG', items.length > 0, `items=${items.length}`);
      // info 给门记录一个短落盘窗，避免把「节流窗口一致性」误压到本用例（该靶点在 C03）
      await sleep(1000);
      // info kill → 重启
      await restartAndReattach(ctx);
      // info 恢复态门应可见
      const after = await ctx.env.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
      const restored = after?.items ?? [];
      ctx.evidence.c02 = { before: items.length, after: restored.length };
      ctx.assertH('H-GATE-RESTORED', restored.length > 0, `restored=${restored.length}`);
      // info 应答恢复态门（agent:toolApprovalRespond 凭 approvalId 全局索引）
      let respondOk = false;
      for (const item of restored) {
        if (item.kind === 'tool_approval') {
          const resp = await ctx.env.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
          respondOk = resp.ok === true;
        }
      }
      ctx.evidence.c02.respondOk = respondOk;
      // info 应答后行为与设计一致（续跑或明确提示），等空闲观察
      const idle = await ctx.idle(ctx.thread, 180_000);
      ctx.evidence.c02.idleOk = idle.ok;
      ctx.addCriteria('R1', '恢复态门（SP-1）闭环：重启后门以恢复态出现、可应答，应答后续跑或有明确提示（按实际行为裁决）');
      return {};
    } finally {
      // info 还原审批规则，避免污染后续用例
      await ctx.env.rpc.settings('set', {
        settings: { agent: { toolPermissionRules: Array.isArray(prevRules) ? prevRules : [] } },
      }).catch(() => undefined);
    }
  },
});

/** W22-C03 gate add 后 <800ms kill：落盘节流窗口崩溃一致性（门不丢不重复） */
const c03 = ex('W22-C03', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 写工作区文件 + ask 规则稳定挂审批门（越界路径可能被模型直接拒绝，无法形成门）
    const snap = await ctx.rpc.settings('get', {});
    const prevRules = snap?.settings?.agent?.toolPermissionRules;
    await ctx.rpc.settings('set', {
      settings: { agent: { toolPermissionRules: [{ behavior: 'ask', toolName: 'write_file' }] } },
    });
    try {
      // info 触发审批，门一出现立即 kill（贴近落盘节流窗口内的崩溃时刻）
      await ctx.send(ctx.thread, { text: '请使用 write 工具把 world 写入 notes/w22-c03.txt（工作区内路径）', mode: 'agent' });
      const deadline = Date.now() + 60_000;
      let items = [];
      while (Date.now() < deadline && items.length === 0) {
        const resp = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
        items = resp?.items ?? [];
        if (items.length === 0) {
          await sleep(200);
        }
      }
      ctx.assertH('H-GATE-HANG', items.length > 0, `items=${items.length}`);
      // info 门出现后 <800ms 内 kill（脚本侧无精确节流时钟，以最快速度重启贴近窗口）
      await restartAndReattach(ctx);
      const after = await ctx.env.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
      const restored = (after?.items ?? []).filter((i) => i.kind === 'tool_approval');
      ctx.evidence.c03 = { before: items.filter((i) => i.kind === 'tool_approval').length, after: restored.length };
      // info 门不丢（>=1）且不重复（与崩溃前数量一致）
      ctx.assertH(
        'H-GATE-EXACT',
        restored.length === ctx.evidence.c03.before && restored.length >= 1,
        `before=${ctx.evidence.c03.before} after=${restored.length}`,
      );
      // info 清场：应答门避免泄漏
      for (const item of restored) {
        await ctx.env.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: false }]).catch(() => undefined);
      }
      await ctx.idle(ctx.thread, 60_000);
      ctx.addCriteria('R1', '节流窗口崩溃一致性：gate add 后立即 kill 重启，门不丢（恢复后可见）且不重复');
      return {};
    } finally {
      // info 还原审批规则，避免污染后续用例
      await ctx.env.rpc.settings('set', {
        settings: { agent: { toolPermissionRules: Array.isArray(prevRules) ? prevRules : [] } },
      }).catch(() => undefined);
    }
  },
});

/** W22-C04 重启后全量对账：线程列表/设置/历史与快照一致 */
const c04 = ex('W22-C04', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    // info 两线程各落一轮对话，形成可对账历史
    await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    await ctx.sendAndWait(tidB, { text: '只回复 YES 两字' }, { timeoutMs: 120_000 });
    // info 重启前快照：listDetails + settings + 各线程 messages
    const detailsBefore = await ctx.rpc.chat('threads:listDetails', []);
    const settingsBefore = await ctx.rpc.settings('get', {});
    const msgsABefore = await ctx.rpc.chat('threads:messages', [ctx.thread]);
    const msgsBBefore = await ctx.rpc.chat('threads:messages', [tidB]);
    // info kill → 重启 → 重挂
    await restartAndReattach(ctx);
    // info 重启后同口径取对账数据
    const detailsAfter = await ctx.env.rpc.chat('threads:listDetails', []);
    const settingsAfter = await ctx.env.rpc.settings('get', {});
    const msgsAAfter = await ctx.env.rpc.chat('threads:messages', [ctx.thread]);
    const msgsBAfter = await ctx.env.rpc.chat('threads:messages', [tidB]);
    // info 线程列表一致：id 集合与数量一致
    const idsBefore = (detailsBefore.threads ?? []).map((t) => t.id).sort();
    const idsAfter = (detailsAfter.threads ?? []).map((t) => t.id).sort();
    ctx.assertH(
      'H-DETAILS-MATCH',
      JSON.stringify(idsBefore) === JSON.stringify(idsAfter),
      `before=${idsBefore.length} after=${idsAfter.length}`,
    );
    // info 设置一致
    ctx.assertH(
      'H-SETTINGS-MATCH',
      JSON.stringify(settingsBefore.settings ?? null) === JSON.stringify(settingsAfter.settings ?? null),
      'settings 快照比对',
    );
    // info 历史一致：消息条数与首末条内容一致
    const norm = (m) => ({ role: m.role, content: String(m.content ?? '').slice(0, 200) });
    const aBefore = (msgsABefore.messages ?? []).map(norm);
    const aAfter = (msgsAAfter.messages ?? []).map(norm);
    const bBefore = (msgsBBefore.messages ?? []).map(norm);
    const bAfter = (msgsBAfter.messages ?? []).map(norm);
    ctx.assertH(
      'H-MSGS-MATCH',
      JSON.stringify(aBefore) === JSON.stringify(aAfter) && JSON.stringify(bBefore) === JSON.stringify(bAfter),
      `A ${aBefore.length}→${aAfter.length} B ${bBefore.length}→${bAfter.length}`,
    );
    ctx.evidence.c04 = { ids: idsBefore.length, aMsgs: aBefore.length, bMsgs: bBefore.length };
    ctx.addCriteria('R1', '持久化对账通过：线程列表、设置、各线程历史与重启前快照一致无丢失');
    // info 评审改走机械转录：对账结论是 RPC 快照比对结果，不在对话消息里
    ctx.judgeThreads = [];
    const detailsMatch = JSON.stringify(idsBefore) === JSON.stringify(idsAfter);
    const settingsMatch = JSON.stringify(settingsBefore.settings ?? null) === JSON.stringify(settingsAfter.settings ?? null);
    const msgsMatch = JSON.stringify(aBefore) === JSON.stringify(aAfter) && JSON.stringify(bBefore) === JSON.stringify(bAfter);
    const transcript = [
      '[user] W22-C04 重启后全量对账',
      `[rpc] detailsMatch=${detailsMatch}（ids ${idsBefore.length}→${idsAfter.length}）; settingsMatch=${settingsMatch}; msgsMatch=${msgsMatch}（A ${aBefore.length}→${aAfter.length}, B ${bBefore.length}→${bAfter.length}）`,
    ].join('\n');
    return { transcript };
  },
});

/** W22-C05 粘贴 >1MB 单条消息：不崩溃、有响应（截断/spill/摘要均算） */
const c05 = ex('W22-C05', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 1.05MB 超长单条输入（express body limit 50MB 内安全）
    const payload = `${'x'.repeat(1_050_000)}\n请总结：上面这串内容的主题，一句话即可`;
    const resp = await ctx.send(ctx.thread, { text: payload, mode: 'ask' });
    ctx.evidence.c05 = { sendOk: resp.ok === true, sendError: resp.error ?? null };
    let replyText = '';
    if (resp.ok !== true) {
      // info 发送被拒也算可读响应路径（不崩溃、错误可读；未成功发送不计入 sentCount，无需修正期望）
      ctx.assertH('H-SEND-READABLE', typeof resp.error === 'string' && resp.error.length > 0, `error=${resp.error}`);
    } else {
      // info 接受后等待响应（截断/spill/摘要均算有响应）
      const idle = await ctx.idle(ctx.thread, 300_000);
      ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
      const msgs = await ctx.messages(ctx.thread);
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
      const replyLen = ctx.lastText(msgs).length;
      ctx.assertH('H-HAS-RESPONSE', Boolean(lastAssistant) && replyLen > 0, `replyLen=${replyLen}`);
      replyText = ctx.lastText(msgs);
      ctx.evidence.c05.replyLen = replyLen;
    }
    // info 评审改用摘要转录：1MB 原文会挤占评审上下文，只保留输入规模与助手回复要点
    ctx.judgeThreads = [];
    const transcript = [
      `[user] （超长输入：1,050,000 个 x 字符 + 末尾要求“请总结上面内容的主题，一句话即可”）`,
      `[assistant] sendOk=${resp.ok === true} sendError=${resp.error ?? ''} replyLen=${replyText.length} reply=${replyText.slice(0, 3000)}`,
    ].join('\n');
    ctx.addCriteria('R1', '超限处理可读：>1MB 单条消息不崩溃、有响应（截断/spill/摘要任一形态均算，拒绝时错误信息可读）');
    return { transcript };
  },
});

/** 波次导出（C06-C10 见 w22-restart-b.mjs，同 wave 聚合） */
export default {
  wave: 'W22',
  title: '主进程重启恢复与展示/持久化边界',
  cases: [c01, c02, c03, c04, c05],
};
