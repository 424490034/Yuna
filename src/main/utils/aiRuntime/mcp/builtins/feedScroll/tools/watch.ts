// info feed_watch：定时刷订阅（接入 yuna Gateway cron，到点唤醒 agent 刷一轮）
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getGatewayManager, loadVendor, resolveYunaDirs } from '../runtime';
import type { FeedState, FeedWatchEntry } from '../types';
import { buildCronParams, jobStateText, JOB_PREFIX, type CronJob } from './watchCron';

// info 默认订阅 id
const DEFAULT_WATCH_ID = 'default';

// info 注册 feed_watch 工具
export function registerFeedWatchTool(server: McpServer): void {
  server.tool(
    'feed_watch',
    '定时刷的开关：登记/查看/暂停/恢复/删除「到点自己刷一轮」的订阅。底层使用 yuna Gateway cron 唤醒 agent，' +
      '到点后先由 feed_watch(action=tick) 做活跃时段/每日上限/最小间隔判定，再决定是否 feed_scroll + feed_share。' +
      '默认每 180 分钟一轮（最小 30，最大 1440），活跃时段 10:00-23:00，每天最多 9 次，两次至少间隔 60 分钟。',
    {
      action: z.enum(['add', 'list', 'pause', 'resume', 'remove', 'tick', 'diag']).optional().describe('add 登记/修改，list 查看（默认），pause 暂停，resume 恢复，remove 删除，tick 到点判定，diag 查看调度状态'),
      id: z.string().optional().describe('订阅名，默认 default；同一 id 重复 add 会更新原任务'),
      source: z.string().optional().describe('定时刷使用的源，默认 auto'),
      query: z.string().optional().describe('定时刷的关键词（如某个 UP 主），配合 source=bilibili-search'),
      every_minutes: z.number().int().min(30).max(1440).optional().describe('多久刷一次（分钟），默认 180，最小 30'),
      active_from: z.number().int().min(0).max(23).optional().describe('活跃时段起点（小时），默认 10'),
      active_to: z.number().int().min(0).max(23).optional().describe('活跃时段终点（小时，不含），默认 23'),
      max_per_day: z.number().int().min(1).max(48).optional().describe('每天最多刷几次，默认 9'),
      min_gap_minutes: z.number().int().min(0).max(1440).optional().describe('两次刷之间至少间隔多少分钟，默认 60'),
      agent_id: z.string().optional().describe('cron 唤醒的 Agent ID，默认 main'),
      channel: z.string().optional().describe('可选：把这一轮的文字结果投递到渠道类型（telegram/feishu/qq/onebot/wechat）'),
      to: z.string().optional().describe('可选：渠道投递目标 chatId；与 channel 同时提供才启用投递'),
      account_id: z.string().optional().describe('可选：渠道账号 ID（channel + to 时使用）'),
    },
    async (args) => {
      const { store, sources } = await loadVendor();
      const { stateDir } = resolveYunaDirs();
      const state = store.loadState(stateDir) as FeedState;
      const action = args.action ?? 'list';
      const watchId = args.id?.trim() || DEFAULT_WATCH_ID;
      const existing = store.findWatch(state, watchId) as FeedWatchEntry | null;
      const lines: string[] = [];
      const manager = await getGatewayManager();

      // info tick：cron 到点后的确定性限流判定（不依赖 Gateway）
      if (action === 'tick') {
        if (!existing) {
          return { content: [{ type: 'text' as const, text: `订阅 ${watchId} 不存在，跳过。` }] };
        }
        const now = Date.now();
        const hour = new Date(now).getHours();
        const from = existing.activeFrom ?? 10;
        const to = existing.activeTo ?? 23;
        const inWindow = from <= to ? hour >= from && hour < to : hour >= from || hour < to;
        const today = store.dayKey() as string;
        const maxPerDay = existing.maxPerDay ?? 9;
        const dayCount = existing.dayKey === today ? existing.dayCount ?? 0 : 0;
        const gapMinutes = Math.max(existing.minGapMinutes ?? 60, existing.everyMinutes);
        const lastWake = existing.lastWakeAt ?? 0;
        let skipReason = '';
        if (existing.enabled === false) skipReason = '订阅已暂停';
        else if (!inWindow) skipReason = `当前 ${hour} 点不在活跃时段 ${from}:00-${to}:00`;
        else if (dayCount >= maxPerDay) skipReason = `今天已刷 ${dayCount} 次，达到上限 ${maxPerDay}`;
        else if (lastWake && now - lastWake < gapMinutes * 60_000) {
          skipReason = `距上次刷不到 ${gapMinutes} 分钟`;
        }
        if (skipReason) {
          store.upsertWatch(state, { ...existing, dayKey: today, dayCount, lastSkipReason: skipReason });
          store.saveState(stateDir, state);
          return { content: [{ type: 'text' as const, text: `跳过：${skipReason}。` }] };
        }
        const entry: FeedWatchEntry = {
          ...existing,
          dayKey: today,
          dayCount: dayCount + 1,
          lastWakeAt: now,
          updatedAt: now,
          lastSkipReason: '',
        };
        store.upsertWatch(state, entry);
        store.saveState(stateDir, state);
        return { content: [{ type: 'text' as const, text: `可以刷：今天第 ${dayCount + 1}/${maxPerDay} 次。` }] };
      }

      if (action !== 'list' && action !== 'diag' && !manager) {
        return {
          content: [{ type: 'text' as const, text: 'Gateway 管理器不可用，无法操作定时刷任务。请确认 OpenClaw/Gateway 已启动。' }],
        };
      }

      if (action === 'diag') {
        lines.push(`Gateway：${manager ? '可用' : '不可用（cron 无法操作）'}`);
        lines.push(`状态目录：${stateDir}`);
        lines.push(`cron 任务名前缀：${JOB_PREFIX}`);
      }

      if (action === 'add') {
        const source = sources.SOURCE_IDS.includes(args.source ?? '') ? (args.source as string) : 'auto';
        const delivery = args.channel && args.to
          ? {
            mode: 'announce',
            channel: args.channel,
            to: args.to,
            ...(args.account_id ? { accountId: args.account_id } : {}),
          }
          : { mode: 'none' };
        const entry: FeedWatchEntry = {
          id: watchId,
          source,
          query: String(args.query ?? existing?.query ?? ''),
          everyMinutes: Math.max(30, Math.min(args.every_minutes ?? existing?.everyMinutes ?? 180, 1440)),
          enabled: true,
          agentId: args.agent_id?.trim() || existing?.agentId || 'main',
          updatedAt: Date.now(),
          activeFrom: args.active_from ?? existing?.activeFrom ?? 10,
          activeTo: args.active_to ?? existing?.activeTo ?? 23,
          maxPerDay: args.max_per_day ?? existing?.maxPerDay ?? 9,
          minGapMinutes: args.min_gap_minutes ?? existing?.minGapMinutes ?? 60,
          dayKey: existing?.dayKey,
          dayCount: existing?.dayCount,
          lastWakeAt: existing?.lastWakeAt,
          lastSkipReason: '',
        };
        const params = buildCronParams(watchId, entry, delivery);
        let jobId = existing?.jobId;
        if (jobId) {
          try {
            await manager!.rpc('cron.update', { id: jobId, ...params });
          } catch {
            // info 旧任务更新失败时清掉，避免留下无人管理的孤儿 cron
            try {
              await manager!.rpc('cron.remove', { id: jobId });
            } catch {
              // info 旧任务可能已不存在
            }
            jobId = undefined;
          }
        }
        if (!jobId) {
          try {
            const created = (await manager!.rpc('cron.add', params)) as { id?: string };
            jobId = created?.id;
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return { content: [{ type: 'text' as const, text: `创建定时刷任务失败：${message}` }] };
          }
        }
        if (!jobId) {
          return { content: [{ type: 'text' as const, text: '创建定时刷任务失败：Gateway 没有返回任务 id。' }] };
        }
        store.upsertWatch(state, { ...entry, jobId });
        store.saveState(stateDir, state);
        lines.push(`定时刷已${existing?.jobId ? '更新' : '开启'}：${watchId}`);
        lines.push(`源 ${entry.source}${entry.query ? ` · ${entry.query}` : ''} · 每 ${entry.everyMinutes} 分钟 · Agent ${entry.agentId}`);
        lines.push(
          `活跃时段 ${entry.activeFrom}:00-${entry.activeTo}:00 · 每天最多 ${entry.maxPerDay} 次 · 两次至少间隔 ${entry.minGapMinutes} 分钟`,
        );
        lines.push(`cron 任务 id：${jobId}${delivery.mode === 'announce' ? ` · 投递 ${args.channel}:${args.to}` : ' · 不投递（结果留在 isolated 会话）'}`);
      }

      if (action === 'pause' || action === 'resume') {
        if (!existing?.jobId) {
          return { content: [{ type: 'text' as const, text: `订阅 ${watchId} 还没登记过，先 action=add。` }] };
        }
        const enabled = action === 'resume';
        try {
          await manager!.rpc('cron.update', { id: existing.jobId, enabled });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { content: [{ type: 'text' as const, text: `${action === 'resume' ? '恢复' : '暂停'}失败：${message}` }] };
        }
        store.upsertWatch(state, { ...existing, enabled, updatedAt: Date.now() });
        store.saveState(stateDir, state);
        lines.push(`订阅 ${watchId} 已${enabled ? '恢复' : '暂停'}。`);
      }

      if (action === 'remove') {
        const target = existing;
        if (!target) {
          return { content: [{ type: 'text' as const, text: `订阅 ${watchId} 不存在。` }] };
        }
        if (target.jobId) {
          try {
            await manager!.rpc('cron.remove', { id: target.jobId });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return { content: [{ type: 'text' as const, text: `删除 cron 任务失败：${message}` }] };
          }
        }
        store.removeWatch(state, watchId);
        store.saveState(stateDir, state);
        lines.push(`订阅 ${watchId} 已删除。`);
      }

      // info list：合并本地订阅与 cron 运行状态
      const jobs: CronJob[] = [];
      if (manager) {
        try {
          const result = (await manager.rpc('cron.list', { includeDisabled: true })) as { jobs?: CronJob[] };
          jobs.push(...(result?.jobs ?? []));
        } catch {
          // info cron 列表拿不到时仍展示本地订阅
        }
      }
      const byId = new Map(jobs.map((job) => [job.id, job]));
      const byName = new Map(jobs.map((job) => [job.name ?? '', job]));
      lines.push('', `定时刷订阅（${state.watch.length} 个）：`);
      if (state.watch.length === 0) {
        lines.push('  （还没有：用 action=add 登记）');
      }
      for (const entry of state.watch) {
        const job = (entry.jobId ? byId.get(entry.jobId) : undefined) ?? byName.get(`${JOB_PREFIX}${entry.id}`);
        const today = store.dayKey() as string;
        const todayCount = entry.dayKey === today ? entry.dayCount ?? 0 : 0;
        const limit = entry.maxPerDay ?? 9;
        const skip = entry.lastSkipReason ? ` · 上次跳过：${entry.lastSkipReason}` : '';
        lines.push(
          `- ${entry.id} · ${entry.enabled === false ? '已暂停' : '开着'} · ${entry.source}${entry.query ? `(${entry.query})` : ''} · ` +
            `每 ${entry.everyMinutes} 分钟 · 今天 ${todayCount}/${limit} 次 · 活跃 ${entry.activeFrom ?? 10}:00-${entry.activeTo ?? 23}:00 · ` +
            `Agent ${entry.agentId} · ${jobStateText(job)}${skip}`,
        );
      }
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    },
  );
}
