// info SP-1 交互门恢复 CDP 实测专用：注册门场景脚本并启动 mock LLM（临时脚本，验证后删除）
// info 用法：npx tsx scripts/e2e-browser/harness/startFixtureSp1.ts
import { startFixtureServer, registerCaseScript } from './fixtureServer';

// info C21 门恢复场景（caseId 需匹配 fixture 的 [E2E:(C|R)\d+] 正则）：
// info 第 1 步返回 write_file 工具调用（confirmWrites=true 触发审批门挂起）；
// info 杀进程重启后恢复门批准 → 续跑真实写文件（不消耗脚本）；
// info 用户续发 [E2E:C21] 消息 → 消费第 2 步 final（验证两段式语义：续跑不自动发起 LLM）
registerCaseScript('C21', [
  {
    kind: 'tools',
    calls: [
      {
        name: 'write_file',
        args: {
          relPath: 'sp1-gate-resume-proof.txt',
          content: 'SP1-RESUMED-MARKER',
        },
      },
    ],
  },
  { kind: 'final', content: 'C21-DONE' },
]);

void (async () => {
  const port = await startFixtureServer(14100);
  console.log(`[fixture] SP1 C21 script ready at http://127.0.0.1:${port}/v1/chat/completions`);
})();
