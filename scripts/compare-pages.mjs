// 多页面 UI 对比截图 v2：每个场景独立 browser context（避免 SPA hash 导航不重载 + localStorage 串扰）
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4173/packages/ide/ide.html';
const OUT = 'output/compare';
mkdirSync(OUT, { recursive: true });

/** 场景清单（url 为完整页面 URL） */
const scenarios = [
  { name: 'main-workspace', url: `${BASE}#/async` },
  { name: 'editor-layout', url: `${BASE}?surface=editor#/async` },
  { name: 'terminal-start', url: `${BASE}#/async?terminalWindow=1&startPage=1` },
  { name: 'browser-window', url: `${BASE}#/async?browserWindow=1` },
];

for (const { name, url } of scenarios) {
  // 每个场景独立 browser：全新 localStorage（等价首次安装状态）
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`shot: ${name}`);
  await browser.close();
}

// 设置面板：先主工作区，再点开设置遍历导航
{
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(`${BASE}#/async`, { waitUntil: 'commit', timeout: 60000 });
  await page.waitForTimeout(9000);
  const settingsBtn = page.locator('.ref-settings-btn').first();
  if (await settingsBtn.count()) {
    await settingsBtn.click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${OUT}/settings-general.png` });
    console.log('shot: settings-general');
    const navLabels = ['外观', '编辑器', '模型', '插件', '执行与安全', '机器人', '规则、技能与子代理', '项目记忆', '自动更新', '内置浏览器', '工具与 MCP', '统计与用量', 'Team 团队'];
    const navMap = {
      外观: 'appearance', 编辑器: 'editor', 模型: 'models', 插件: 'plugins',
      执行与安全: 'execution', 机器人: 'bots', '规则、技能与子代理': 'rules',
      项目记忆: 'memory', 自动更新: 'autoupdate', 内置浏览器: 'browser',
      '工具与 MCP': 'mcp', 统计与用量: 'stats', 'Team 团队': 'team',
    };
    for (const label of navLabels) {
      // 导航列表可能溢出需滚动：用 scrollIntoViewIfNeeded
      const item = page.locator('.ref-settings-mount').getByText(label, { exact: true }).first();
      if (await item.count()) {
        try {
          await item.scrollIntoViewIfNeeded();
          await item.click({ timeout: 3000 });
          await page.waitForTimeout(1200);
          await page.screenshot({ path: `${OUT}/settings-${navMap[label] ?? label}.png` });
          console.log(`shot: settings-${navMap[label] ?? label}`);
        } catch (e) {
          console.log(`nav ${label} click failed: ${String(e).slice(0, 80)}`);
        }
      } else {
        console.log(`nav ${label} not found`);
      }
    }
  }
  await browser.close();
}
console.log('done');
