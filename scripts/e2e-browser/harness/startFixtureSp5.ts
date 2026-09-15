// info SP-5 规则注入 CDP 实测专用：C22 场景脚本 + mock LLM（临时脚本，验证后删除）
// info 用法：npx tsx scripts/e2e-browser/harness/startFixtureSp5.ts
// info 验证前置：%TEMP%\.yuna\agent.json 写入 project 级 always 规则（内容含 SP5-PROJECT-RULE-MARKER）
// info 断言链路：发送 [E2E:C22] → GET /mock/last-system → system 含标记正文与「（项目级）」来源标注
import { startFixtureServer, registerCaseScript } from './fixtureServer';

// info C22 规则注入场景（caseId 需匹配 fixture 的 [E2E:(C|R)\d+] 正则）：单步 final 收口
registerCaseScript('C22', [{ kind: 'final', content: 'C22-DONE' }]);

void (async () => {
  const port = await startFixtureServer(14100);
  console.log(`[fixture] SP5 C22 script ready at http://127.0.0.1:${port}/v1/chat/completions`);
})();
