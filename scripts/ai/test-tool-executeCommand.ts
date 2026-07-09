
import { AIAgent } from '../../src/main/utils/ai/index';
import { parseAndPrintResult } from './test-utils';

async function main() {
  console.log('正在初始化 AI Agent...');
  const agent = AIAgent.getInstance();

  // 警告：执行命令有风险
  const prompt = '请执行 echo "Hello from executeCommand test" 命令，并返回输出结果。';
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
