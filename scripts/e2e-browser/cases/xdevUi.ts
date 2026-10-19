// info xd:// 设备面 UI 实测：CDP 直连 IDE 页面，经**前端 composer 真实发起会话**排查渲染与回显
// info 用法：pnpm tsx scripts/e2e-browser/cases/xdevUi.ts [--no-launch]
// info 链路：start:debug:ide → CDP → IDE renderer page → composer 输入 → Enter 发送 → DOM 断言（消息回显 + 设备/工具卡）
// info 与 xdevL2（主进程 RPC 链路）互补：本脚本验证**前端页面/渲染层**链路
import * as fs from 'fs';
import * as path from 'path';
import { AppLauncher } from '../harness/appLauncher';
import { seedMockProvider } from '../harness/client';
import { startFixtureServer } from '../harness/fixtureServer';
import { findIdePage, sendViaComposer, waitForText } from '../harness/pageDriver';

/** 单条 UI 用例 */
interface UiCase {
  id: string;
  message: string;
  /** DOM 文本断言（任一命中即通过；等待上限 240s） */
  expectAny: string[];
  /** 发送后等待回显出现的最长毫秒 */
  timeoutMs?: number;
}

/** 主流程 */
async function main(): Promise<number> {
  const noLaunch = process.argv.includes('--no-launch');
  const launcher = new AppLauncher();
  try {
    if (!noLaunch) {
      // info 预写 IDE 设置（MCP e2e server + xdev 开关；与 xdevL2 同源）
      const userDataDir = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug-userdata-ide');
      fs.mkdirSync(userDataDir, { recursive: true });
      const settingsPath = path.join(userDataDir, 'ide-yuna-settings.json');
      let filePayload: Record<string, unknown> = {};
      try {
        filePayload = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as Record<string, unknown>;
      } catch {
        // 首次运行无设置文件
      }
      const storeKey = 'IDE_YUNA_SETTINGS_STORE';
      const settings = (filePayload[storeKey] ?? {}) as { agent?: Record<string, unknown>; mcp?: Record<string, unknown> };
      settings.agent = { ...(settings.agent ?? {}), xdevTools: true };
      settings.mcp = {
        ...(settings.mcp ?? {}),
        ideServers: [
          {
            id: 'ide.e2e',
            name: 'e2e',
            transport: 'stdio',
            command: process.execPath,
            args: [path.resolve(process.cwd(), 'scripts/e2e-browser/fixtures/xdevMcpServer.mjs')],
            enabled: true,
          },
        ],
      };
      filePayload[storeKey] = settings;
      fs.writeFileSync(settingsPath, JSON.stringify(filePayload, null, 2), 'utf-8');
      await launcher.startDebugIde();
    }
    const ready = await launcher.waitReady(420000);
    console.log(`[xdev-ui] IDE 实例就绪 cdpPort=${ready.cdpPort} servePort=${ready.servePort}`);

    await startFixtureServer();
    await seedMockProvider(ready.servePort, 'http://127.0.0.1:0');

    // info CDP 连接 + 定位 IDE 页面（无页面则断开重连轮询）
    const { browser, page } = await findIdePage(ready.cdpPort, 180000);
    console.log(`[xdev-ui] IDE 页面就绪 url=${page.url()}`);

    // info UI 用例（前端 composer 发起；断言 DOM 回显）
    const cases: UiCase[] = [
      {
        id: 'ui-xd-listing',
        message: '调用 read 工具读取路径 xd://，然后告诉我挂载了哪些设备名。必须真实调用 read 工具。',
        expectAny: ['mounted tool devices', 'xd://'],
      },
      {
        id: 'ui-local-write-readback',
        message: '真实调用两次工具：① write 工具写 local://ui-plan.md，content 为 "# UI 计划"；② read 工具读回 local://ui-plan.md。最后回复读回的第一行。',
        expectAny: ['UI 计划'],
      },
      {
        id: 'ui-mcp-device-exec',
        message: '真实调用：① read xd://；② write 工具执行设备 xd://mcp__e2e__echo（path 精确此名，content 为 {"text":"ui-ping"}）。最后回复设备返回原文。',
        expectAny: ['echo:ui-ping'],
      },
    ];

    const results: Array<{ id: string; pass: boolean; hit: string | null }> = [];
    for (const kase of cases) {
      process.stdout.write(`[xdev-ui] ${kase.id} ... `);
      try {
        await sendViaComposer(page, kase.message);
        const hit = await waitForText(page, kase.expectAny, kase.timeoutMs ?? 240000);
        results.push({ id: kase.id, pass: hit !== null, hit });
        console.log(hit !== null ? `PASS（命中「${hit}」）` : 'FAIL（DOM 未出现期望文本）');
      } catch (error) {
        results.push({ id: kase.id, pass: false, hit: null });
        console.log(`FAIL — ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // info 渲染层卡片存在性核对（设备/工具卡 DOM 标记）
    const cardStats = await page
      .evaluate(() => ({
        toolCards: document.querySelectorAll('.ref-tool-card').length,
        xdevMarkers: (document.body.innerText.match(/xd:\/\//g) ?? []).length,
      }))
      .catch(() => ({ toolCards: 0, xdevMarkers: 0 }));
    console.log(`[xdev-ui] DOM 统计：工具卡 ${cardStats.toolCards} 个；xd:// 文本出现 ${cardStats.xdevMarkers} 次`);

    const passed = results.filter((r) => r.pass).length;
    const reportDir = path.resolve(process.cwd(), 'node_modules/.cache/yuna-xdev-l2');
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, `ui-report-${Date.now()}.json`);
    fs.writeFileSync(
      reportPath,
      JSON.stringify({ generatedAt: new Date().toISOString(), startup: 'start:debug:ide', results, cardStats }, null, 2),
      'utf-8',
    );
    console.log(`\n[xdev-ui] ${passed}/${results.length} 通过；报告：${reportPath}`);
    await browser.close();
    return passed === results.length ? 0 : 1;
  } finally {
    if (!noLaunch) {
      console.log('[xdev-ui] 收尾：结束本次调试实例 ...');
      try {
        await launcher.stop();
      } catch {
        // 收尾失败不改变结论
      }
    }
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error('[xdev-ui] 执行失败:', error);
    process.exit(1);
  });
