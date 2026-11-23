// info 原生浏览器 E2E 用例表：经 write xd://browser_control 驱动 Edge 原生视图并断言页面副作用
import * as fs from 'fs';
import { waitForEvent } from '../harness/fixtureServer';
import {
  browserCall,
  extractPngPath,
  runCase,
  type BrowserCaseCtx,
  type BrowserCaseResult,
} from './browserControlRunner';

// info 构建原生浏览器用例集
export function buildBrowserCases(): Array<{
  id: string;
  name: string;
  run: (ctx: BrowserCaseCtx) => Promise<BrowserCaseResult>;
}> {
  return [
    {
      id: 'C01',
      name: 'browser_control 导航并读取页面',
      run: (ctx) =>
        runCase(ctx, {
          id: 'C01',
          name: 'browser_control 导航并读取页面',
          message: '用 browser_control 打开 fixture 表单页并读取页面内容',
          marker: 'BROWSER-NAV-DONE',
          steps: [
            {
              kind: 'tools',
              calls: [
                browserCall({ action: 'navigate', url: `${ctx.fixBase}/form` }),
              ],
            },
            { kind: 'tools', calls: [browserCall({ action: 'readPage' })] },
            { kind: 'final', content: 'BROWSER-NAV-DONE' },
          ],
          assert: async (checks, evidence) => {
            checks.includes(
              evidence.resultText,
              'E2E-FORM',
              '读页返回 fixture 标题',
            );
            checks.includes(evidence.resultText, 'GO', '读页返回表单按钮');
          },
        }),
    },
    {
      id: 'C02',
      name: 'browser_control 输入并提交表单',
      run: (ctx) =>
        runCase(ctx, {
          id: 'C02',
          name: 'browser_control 输入并提交表单',
          message: '用 browser_control 在表单输入 e2e-typed 并回车提交',
          marker: 'BROWSER-INPUT-DONE',
          steps: [
            {
              kind: 'tools',
              calls: [
                browserCall({ action: 'navigate', url: `${ctx.fixBase}/form` }),
              ],
            },
            {
              kind: 'tools',
              calls: [
                browserCall({
                  action: 'inputText',
                  selector: '#q',
                  text: 'e2e-typed',
                  press_enter: true,
                }),
              ],
            },
            { kind: 'final', content: 'BROWSER-INPUT-DONE' },
          ],
          assert: async (checks) => {
            const event = await waitForEvent('form-submit');
            checks.add(
              event.value === 'e2e-typed',
              `表单提交值应为 e2e-typed，实际=${JSON.stringify(event.value)}`,
            );
          },
        }),
    },
    {
      id: 'C03',
      name: 'browser_control 截图落盘',
      run: (ctx) =>
        runCase(ctx, {
          id: 'C03',
          name: 'browser_control 截图落盘',
          message: '用 browser_control 打开表单页并截图保存',
          marker: 'BROWSER-SHOT-DONE',
          steps: [
            {
              kind: 'tools',
              calls: [
                browserCall({ action: 'navigate', url: `${ctx.fixBase}/form` }),
              ],
            },
            {
              kind: 'tools',
              calls: [
                browserCall({
                  action: 'screenshotPage',
                  file_path: '.yuna/browser-captures/e2e-browser-control.png',
                }),
              ],
            },
            { kind: 'final', content: 'BROWSER-SHOT-DONE' },
          ],
          assert: async (checks, evidence) => {
            const file = extractPngPath(evidence.resultText);
            checks.add(file !== null, '截图结果包含 PNG 绝对路径');
            checks.add(
              file !== null && fs.existsSync(file),
              `截图文件已落盘: ${file ?? '无'}`,
            );
          },
        }),
    },
    {
      id: 'C04',
      name: 'browser_control 读取标签状态',
      run: (ctx) =>
        runCase(ctx, {
          id: 'C04',
          name: 'browser_control 读取标签状态',
          message: '用 browser_control 读取当前标签页状态',
          marker: 'BROWSER-TABS-DONE',
          steps: [
            { kind: 'tools', calls: [browserCall({ action: 'tabs' })] },
            { kind: 'final', content: 'BROWSER-TABS-DONE' },
          ],
          assert: async (checks, evidence, caseCtx) => {
            checks.includes(
              evidence.resultText,
              '127.0.0.1',
              '标签状态包含 fixture 地址',
            );
            const tabId = await caseCtx.driver.getActiveTabId();
            checks.add(Boolean(tabId), '标签栏可读取激活 tabId');
          },
        }),
    },
  ];
}
