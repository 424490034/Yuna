// info M6 联调用：独立启动 fixture server（mock LLM @ 14100，供 IDE 手动配置 custom provider 使用）
// info 用法：npx tsx scripts/e2e-browser/harness/startFixture.ts
import { startFixtureServer } from './fixtureServer';

// info 启动并常驻（Ctrl+C 退出）
void (async () => {
  const port = await startFixtureServer(14100);
  console.log(`[fixture] mock LLM ready at http://127.0.0.1:${port}/v1/chat/completions`);
})();
