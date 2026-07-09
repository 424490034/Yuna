
import { AIAgent } from '../../src/main/utils/ai/index';
import { parseAndPrintResult } from './test-utils';

async function main() {
  console.log('正在初始化 AI Agent...');
  const agent = AIAgent.getInstance();

  const prompt = '请在 scripts/ai 目录下创建一个名为 temp-test.txt 的文件，内容是 "This is a test file created by AI agent."，创建完成后请告诉我。';
  console.log(`\n用户输入: ${prompt}\n`);

  try {
    const result = await agent.chat([
      { role: 'user', content: prompt }
    ]);

    parseAndPrintResult(result);

  } catch (error) {
    console.error('发生错误:', error);
  }
}

main();
