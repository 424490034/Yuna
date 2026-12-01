/**
 * connector 服务键可读性验证（Electron 主进程执行）。
 *
 * 构造成功后用 ctx.get(服务键) 与 ctx[服务键] 两条路径确认服务真的可被插件取到，
 * 这是「插件 inject 后能拿到服务」的直接证据。结果写入 node_modules/.cache（不入库）。
 */
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

/** 结果输出目录 */
const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-connector-probe');

/** 用包自带 schema 补齐配置默认值 */
function resolveConfig(ctor) {
  try {
    return typeof ctor?.Config === 'function' ? ctor.Config({}) : {};
  } catch {
    return {};
  }
}

/** 读取服务：优先 ctx.get(key)，其次属性访问 */
function readService(ctx, key) {
  try {
    const viaGet = typeof ctx.get === 'function' ? ctx.get(key) : undefined;
    if (viaGet) {
      return { via: 'get', ok: true, kind: typeof viaGet, ctor: viaGet?.constructor?.name ?? '' };
    }
  } catch (error) {
    // info 未提供时会抛错，继续尝试属性访问
  }
  const viaProp = ctx[key];
  if (viaProp) {
    return { via: 'prop', ok: true, kind: typeof viaProp, ctor: viaProp?.constructor?.name ?? '' };
  }
  return { ok: false };
}

/** 挂载服务 */
async function mount(ctx, specifier) {
  const mod = await import(specifier);
  const ctor = mod.default;
  if (typeof ctor !== 'function') {
    return { ok: false, reason: 'not constructable' };
  }
  new ctor(ctx, resolveConfig(ctor));
  return { ok: true };
}

app.whenReady().then(async () => {
  const out = [];
  try {
    const { Context } = await import('@deepseek-ai/cordis');
    const ctx = new Context();
    for (const [label, specifier, key] of [
      ['subprocess', '@deepseek-ai/dsh-subprocess-local', 'subprocess'],
      ['systemPrompt', '@deepseek-ai/dsh-system-prompt', 'systemPrompt'],
      ['skills', '@deepseek-ai/dsh-skill', 'skills'],
      ['cliAccounts', '@deepseek-ai/dsh-cli-account', 'cliAccounts'],
      ['upstreamSkills', '@deepseek-ai/dsh-upstream-skills', 'upstreamSkills'],
    ]) {
      const mounted = await mount(ctx, specifier);
      out.push({ label, mounted, service: mounted.ok ? readService(ctx, key) : null });
    }
    await ctx.fiber.dispose();
  } catch (error) {
    out.push({ label: 'fatal', reason: String(error?.message ?? error) });
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(path.join(CACHE_DIR, 'service-result.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log('CONNECTOR_SERVICE_PROBE_DONE');
  app.quit();
});
