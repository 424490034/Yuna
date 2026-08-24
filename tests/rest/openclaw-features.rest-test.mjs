/**
 * openclaw feature REST 自动化测试（批次 2）
 *
 * 覆盖页面（features/openclaw）：
 * 1. Cron：list/create/update/toggle/trigger/del
 * 2. Channels（只读）：list/detail/status/accounts/targets/form/config(GET)
 * 3. Settings：query/edit（改后还原原值）
 * 4. Devices（只读）：list
 * 5. Skills（只读）：list/quick-access/list-local/clawhub-capability
 * 6. ImageGeneration（只读）：config/status/providers
 * 7. Models（只读）：list/catalog
 * 8. Agents：list/detail + create/edit/del（用后即删）
 * 9. Subagents（只读）：list/stats/graph
 * 10. Bindings（只读）：list/stats/graph/channels
 * 11. Sessions（只读）：list/summaries
 * 12. Providers（只读）：list/detail/vendors + validate（不落库）
 * 13. Usage/Diagnostics/Logs（只读）：stats/recent-token-history/diagnostics/logs
 * 14. Dreaming（只读）：status
 * 15. GroupChat：room 完整 CRUD + role/strategy/company/task 只读
 * 16. Gateway（只读）：status/info/health
 *
 * 策略：完整读写含破坏性，写操作自带清理（用后即删/还原）
 * 运行：node tests/rest/openclaw-features.rest-test.mjs
 * 环境：AI_TEST_PORT 可覆盖端口（默认探测 13114 起）
 */

const DEFAULT_PORT_START = 13114;
const DEFAULT_PORT_END = 13130;
const READY_PATH = '/api/ai/control/query';

const results = [];

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function probePort(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${READY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function resolvePort() {
  const explicit = Number(process.env.AI_TEST_PORT);
  if (Number.isInteger(explicit) && explicit > 0) {
    if (await probePort(explicit)) return explicit;
    console.warn(`AI_TEST_PORT=${explicit} 未就绪，回退探测默认端口`);
  }
  for (let p = DEFAULT_PORT_START; p <= DEFAULT_PORT_END; p += 1) {
    if (await probePort(p)) return p;
  }
  return null;
}

async function postJson(port, path, body, timeoutMs = 25000) {
  const url = path.startsWith('http') ? path : `http://127.0.0.1:${port}${path.startsWith('/api') ? path : `/api${path}`}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await res.text();
  let data = raw;
  try {
    data = JSON.parse(raw);
  } catch {
    // 非 JSON 保留原文
  }
  return { status: res.status, data, raw };
}

const ctx = { cronId: null, agentId: null, roomId: null, settingKeys: [] };

async function main() {
  const port = await resolvePort();
  if (!port) {
    console.error('未探测到可用的 nodeServer 端口，请先启动应用');
    process.exit(1);
  }
  console.log('========================================');
  console.log('openclaw feature REST 自动化测试（批次 2）');
  console.log('========================================\n');
  console.log(`[环境] nodeServer 端口: ${port}\n`);

  const stamp = Date.now();

  // ============ 0. Gateway（只读） ============
  console.log('--- 0. Gateway（只读） ---');
  let gwUp = false;
  {
    const r = await postJson(port, '/api/openclaw/gateway/status', {});
    gwUp = r.status === 200 && r.data?.state === 'running';
    record('gw-0 gateway 状态', r.status === 200 && typeof r.data?.state === 'string', `state=${r.data?.state ?? '无'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/gateway/info', {});
    record('gw-1 gateway 信息', r.status === 200 && 'port' in (r.data ?? {}), `port=${r.data?.port ?? '无'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/gateway/health', {});
    record('gw-2 gateway 健康检查', r.status === 200 && 'ok' in (r.data ?? {}), `ok=${r.data?.ok ?? '无'}`);
  }

  // ============ 1. Cron ============
  console.log('\n--- 1. Cron ---');
  {
    const r = await postJson(port, '/api/openclaw/cron/list', {});
    const ok = r.status === 200 && Array.isArray(r.data);
    record('cron-1 定时任务列表', ok, `count=${Array.isArray(r.data) ? r.data.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/cron/create', {
      name: `自动测试任务-${stamp}`,
      message: '自动化测试定时任务消息',
      schedule: '0 4 * * *',
      agentId: 'main',
      enabled: true,
    });
    ctx.cronId = r.data?.id ?? r.data?.taskId ?? r.data?.jobId ?? r.data?.data?.id;
    record('cron-2 创建定时任务', r.status === 200 && !!ctx.cronId, `id=${ctx.cronId ?? '无'} raw=${r.raw.slice(0, 200)}`);
  }
  if (ctx.cronId) {
    {
      const r = await postJson(port, '/api/openclaw/cron/update', {
        id: ctx.cronId,
        message: '更新后的定时任务消息',
      });
      record('cron-3 更新定时任务', r.status === 200, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/cron/toggle', { id: ctx.cronId, enabled: false });
      record('cron-4 暂停定时任务', r.status === 200, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/cron/trigger', { id: ctx.cronId });
      record('cron-5 手动触发定时任务', r.status === 200, `raw=${r.raw.slice(0, 150)}`);
    }
    {
      const r = await postJson(port, '/api/openclaw/cron/del', { id: ctx.cronId });
      record('cron-6 删除定时任务（清理）', r.status === 200, '');
    }
  }

  // ============ 2. Channels（只读） ============
  console.log('\n--- 2. Channels（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/channels/list', {});
    record('ch-1 渠道配置列表', r.status === 200 && 'channels' in (r.data ?? {}), `count=${Array.isArray(r.data?.channels) ? r.data.channels.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/channels/status', {});
    record('ch-2 渠道运行状态', r.status === 200 && 'channels' in (r.data ?? {}), `count=${Array.isArray(r.data?.channels) ? r.data.channels.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/channels/accounts', {});
    record('ch-3 渠道账号聚合', r.status === 200 && 'channels' in (r.data ?? {}), `count=${Array.isArray(r.data?.channels) ? r.data.channels.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/channels/targets', { channelType: 'telegram' });
    record('ch-4 渠道目标解析', r.status === 200 && 'targets' in (r.data ?? {}), '');
  }
  {
    const r = await postJson(port, '/api/openclaw/channels/form', { channelType: 'telegram' });
    record('ch-5 渠道表单值', r.status === 200 && 'values' in (r.data ?? {}), `status=${r.status}`);
  }

  // ============ 3. Settings ============
  console.log('\n--- 3. Settings ---');
  {
    const r = await postJson(port, '/api/openclaw/settings/query', {});
    const ok = r.status === 200 && (r.data?.success === true || 'data' in (r.data ?? {}) || typeof r.data === 'object');
    record('set-1 全部设置查询', ok, '');
  }
  // edit 一个无害 key 后还原
  {
    const r = await postJson(port, '/api/openclaw/settings/edit', { key: 'rest_test_flag', value: `test-${stamp}` });
    record('set-2 写入测试设置', r.status === 200 && r.data?.success === true, '');
  }
  {
    const r = await postJson(port, '/api/openclaw/settings/query', { key: 'rest_test_flag' });
    record('set-3 回读测试设置', r.status === 200 && r.data?.value === `test-${stamp}`, `value=${r.data?.value ?? '无'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/settings/edit', { key: 'rest_test_flag', value: null });
    record('set-4 清理测试设置', r.status === 200, '');
  }

  // ============ 4. Devices（只读） ============
  console.log('\n--- 4. Devices（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/devices/list', {});
    record('dev-1 设备配对列表', r.status === 200 && typeof r.data === 'object', `status=${r.status}`);
  }

  // ============ 5. Skills（只读） ============
  console.log('\n--- 5. Skills（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/skills/quick-access', {});
    record('sk-1 快捷技能列表', r.status === 200 && 'skills' in (r.data ?? {}), `count=${Array.isArray(r.data?.skills) ? r.data.skills.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/skills/list-local', {});
    record('sk-2 本地技能扫描', r.status === 200 && 'skills' in (r.data ?? {}), `count=${Array.isArray(r.data?.skills) ? r.data.skills.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/skills/clawhub-capability', {});
    record('sk-3 ClawHub 能力探测', r.status === 200 && 'capability' in (r.data ?? {}), '');
  }

  // ============ 6. ImageGeneration（只读） ============
  console.log('\n--- 6. ImageGeneration（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/image-generation/config', {});
    record('img-1 图片生成配置', r.status === 200 && (r.data?.success === true || 'data' in (r.data ?? {})), '');
  }
  {
    const r = await postJson(port, '/api/openclaw/image-generation/status', {});
    record('img-2 图片生成状态', r.status === 200 && 'available' in (r.data ?? {}), `available=${r.data?.available ?? '无'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/image-generation/providers', {});
    record('img-3 图片生成供应商', r.status === 200 && (Array.isArray(r.data?.data) || Array.isArray(r.data)), '');
  }

  // ============ 7. Models（只读） ============
  console.log('\n--- 7. Models（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/models/list', {});
    record('mod-1 模型列表', r.status === 200 && ('result' in (r.data ?? {}) || Array.isArray(r.data)), '');
  }
  {
    const r = await postJson(port, '/api/openclaw/models/catalog', {});
    record('mod-2 模型目录', r.status === 200 && ('result' in (r.data ?? {}) || Array.isArray(r.data)), '');
  }

  // ============ 8. Agents ============
  console.log('\n--- 8. Agents ---');
  {
    const r = await postJson(port, '/api/openclaw/agents/list', {});
    record('agt-1 智能体列表', r.status === 200 && r.data?.success === true, '');
  }
  {
    const r = await postJson(port, '/api/openclaw/agents/create', {
      name: `自动测试智能体-${stamp}`,
      identity: { name: `自动测试智能体-${stamp}`, persona: '自动化测试创建的智能体' },
    });
    const agentName = `自动测试智能体-${stamp}`;
    const created = (r.data?.agents ?? []).find((a) => a.name === agentName);
    ctx.agentId = created?.id ?? r.data?.agent?.id ?? r.data?.agentId ?? null;
    record('agt-2 创建智能体', r.status === 200 && r.data?.success === true && !!ctx.agentId, `agentId=${ctx.agentId ?? '无'} raw=${r.raw.slice(0, 200)}`);
  }
  if (ctx.agentId) {
    {
      const r = await postJson(port, '/api/openclaw/agents/detail', { agentId: ctx.agentId });
      record('agt-3 智能体详情', r.status === 200 && r.data?.success === true && !!r.data?.agent, `name=${r.data?.agent?.name ?? '无'}`);
    }
    {
      const r = await postJson(port, '/api/openclaw/agents/edit', { agentId: ctx.agentId, identity: { theme: '已更新描述' } });
      record('agt-4 编辑智能体', r.status === 200 && r.data?.success === true, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/agents/del', { agentId: ctx.agentId }, 200000);
      // 删除会触发 Gateway 强制重启，轮询等待其恢复运行
      let up = false;
      for (let i = 0; i < 30; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const s = await postJson(port, '/api/openclaw/gateway/status', {});
        if (s.data?.state === 'running') {
          up = true;
          break;
        }
      }
      record('agt-5 删除智能体（清理）', r.status === 200 && r.data?.success === true && up, `gatewayRecovered=${up} status=${r.status}`);
    }
  }

  // ============ 9. Subagents（只读） ============
  console.log('\n--- 9. Subagents（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/subagents/list', {});
    record('sub-1 子智能体运行列表', r.status === 200 && 'subagents' in (r.data ?? {}), `count=${Array.isArray(r.data?.subagents) ? r.data.subagents.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/subagents/stats', {});
    record('sub-2 子智能体统计', r.status === 200 && 'stats' in (r.data ?? {}), '');
  }
  {
    const r = await postJson(port, '/api/openclaw/subagents/graph', {});
    record('sub-3 子智能体图谱', r.status === 200 && 'graph' in (r.data ?? {}), '');
  }

  // ============ 10. Bindings（只读） ============
  console.log('\n--- 10. Bindings（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/bindings/list', {});
    record('bind-1 路由绑定列表', r.status === 200 && 'bindings' in (r.data ?? {}), `count=${Array.isArray(r.data?.bindings) ? r.data.bindings.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/bindings/stats', {});
    record('bind-2 绑定统计', r.status === 200 && 'stats' in (r.data ?? {}), '');
  }
  {
    const r = await postJson(port, '/api/openclaw/bindings/graph', {});
    record('bind-3 绑定图谱', r.status === 200 && 'graph' in (r.data ?? {}), '');
  }
  {
    const r = await postJson(port, '/api/openclaw/bindings/channels', {});
    record('bind-4 绑定渠道列表', r.status === 200 && 'channels' in (r.data ?? {}), '');
  }

  // ============ 11. Sessions（只读） ============
  console.log('\n--- 11. Sessions（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/sessions/list', {});
    record('ses-1 会话列表', r.status === 200 && Array.isArray(r.data?.sessions), `count=${Array.isArray(r.data?.sessions) ? r.data.sessions.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/sessions/summaries', { sessionKeys: [] });
    record('ses-2 会话摘要（空列表）', r.status === 200 && r.data?.success === true, '');
  }

  // ============ 12. Providers（只读 + validate） ============
  console.log('\n--- 12. Providers（只读 + validate） ---');
  {
    const r = await postJson(port, '/api/openclaw/providers/list', {});
    record('prv-1 供应商账户列表', r.status === 200 && Array.isArray(r.data), `count=${Array.isArray(r.data) ? r.data.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/providers/vendors', {});
    record('prv-2 供应商注册表', r.status === 200 && Array.isArray(r.data), `count=${Array.isArray(r.data) ? r.data.length : '?'}`);
  }
  // validate 不落库，用一个不存在的 provider 验证错误处理
  {
    const r = await postJson(port, '/api/openclaw/providers/validate', { providerId: 'non-existent-provider-x', apiKey: 'sk-test-invalid' });
    record('prv-3 供应商校验（无效 key）', r.status === 200 && 'valid' in (r.data ?? {}), `valid=${r.data?.valid ?? '无'}`);
  }

  // ============ 13. Usage/Diagnostics/Logs（只读） ============
  console.log('\n--- 13. Usage/Diagnostics/Logs（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/usage/stats', {});
    record('use-1 用量统计', r.status === 200, `status=${r.status}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/usage/recent-token-history?limit=50', {});
    record('use-2 近期 token 历史', r.status === 200 && Array.isArray(r.data), `count=${Array.isArray(r.data) ? r.data.length : '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/diagnostics/snapshot', {});
    record('diag-1 诊断快照', r.status === 200 && typeof r.data?.platform === 'string', `platform=${r.data?.platform ?? '无'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/logs/query?tailLines=50', {});
    record('logs-1 主进程日志尾部', r.status === 200 && typeof r.data?.content === 'string', `len=${r.data?.content?.length ?? 0}`);
  }

  // ============ 14. Dreaming（只读） ============
  console.log('\n--- 14. Dreaming（只读） ---');
  {
    const r = await postJson(port, '/api/openclaw/dreaming/status', {});
    record('dream-1 梦境系统状态', r.status === 200 && 'data' in (r.data ?? {}), `enabled=${r.data?.data?.enabled ?? '无'}`);
  }

  // ============ 15. GroupChat ============
  console.log('\n--- 15. GroupChat ---');
  {
    const r = await postJson(port, '/api/openclaw/groupchat/room/list', { page: 1, pageSize: 10 });
    record('gc-1 群聊房间列表', r.status === 200 && r.data?.success === true, `total=${r.data?.data?.total ?? '?'}`);
  }
  {
    const r = await postJson(port, '/api/openclaw/groupchat/room/create', {
      name: `自动测试房间-${stamp}`,
      description: '自动化测试创建的房间',
    });
    ctx.roomId = r.data?.data?.id ?? r.data?.data?.roomId ?? r.data?.roomId ?? null;
    record('gc-2 创建房间', r.status === 200 && r.data?.success === true && !!ctx.roomId, `roomId=${ctx.roomId ?? '无'} raw=${r.raw.slice(0, 200)}`);
  }
  if (ctx.roomId) {
    {
      const r = await postJson(port, '/api/openclaw/groupchat/room/detail', { roomId: ctx.roomId });
      record('gc-3 房间详情', r.status === 200 && r.data?.success === true && !!r.data?.data, `name=${r.data?.data?.name ?? '无'}`);
    }
    {
      const r = await postJson(port, '/api/openclaw/groupchat/room/update', { roomId: ctx.roomId, updates: { name: `自动测试房间-改名-${stamp}` } });
      record('gc-4 更新房间', r.status === 200 && r.data?.success === true, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/groupchat/room/pause', { roomId: ctx.roomId });
      record('gc-5 暂停房间', r.status === 200 && r.data?.success === true, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/groupchat/room/resume', { roomId: ctx.roomId });
      record('gc-6 恢复房间', r.status === 200 && r.data?.success === true, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/groupchat/strategy/list', { roomId: ctx.roomId });
      record('gc-9 策略列表', r.status === 200 && r.data?.success === true, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/groupchat/task/list', { roomId: ctx.roomId, page: 1, pageSize: 10 });
      record('gc-11 任务列表', r.status === 200 && r.data?.success === true, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/groupchat/member/list', { roomId: ctx.roomId });
      record('gc-12 成员列表', r.status === 200 && r.data?.success === true, '');
    }
    {
      const r = await postJson(port, '/api/openclaw/groupchat/room/delete', { roomId: ctx.roomId });
      record('gc-7 删除房间（清理）', r.status === 200 && r.data?.success === true, '');
    }
  }
  {
    const r = await postJson(port, '/api/openclaw/groupchat/company/list', { page: 1, pageSize: 10 });
    record('gc-10 公司列表', r.status === 200 && r.data?.success === true, '');
  }
  {
    const r = await postJson(port, '/api/openclaw/groupchat/role/list', { page: 1, pageSize: 10 });
    record('gc-8 角色列表', r.status === 200 && r.data?.success === true, '');
  }

  // ============ 汇总 ============
  console.log('\n========================================');
  console.log('测试汇总');
  console.log('========================================');
  const passed = results.filter((x) => x.ok).length;
  for (const x of results) {
    console.log(`  [${x.ok ? 'PASS' : 'FAIL'}] ${x.name}${x.detail ? ` — ${x.detail}` : ''}`);
  }
  console.log(`\n通过 ${passed} / ${results.length}，失败 ${results.length - passed}`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error('测试脚本异常:', err);
  process.exit(1);
});
