import { AIAgent } from '../../src/main/utils/ai/index';
import { parseAndPrintResult } from './test-utils';

async function main() {
  console.log('正在初始化 AI Agent...');
  const agent = AIAgent.getInstance();

  const prompt = '请帮我查询一下本机的系统配置信息，包括CPU、内存和操作系统信息';
  console.log(`\n用户输入: ${prompt}\n`);

  try {
    const result = await agent.chat([{ role: 'user', content: prompt }]);

    parseAndPrintResult(result);
  } catch (error) {
    console.error('发生错误:', error);
  }
}

main();
