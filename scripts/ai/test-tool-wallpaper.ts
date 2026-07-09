import { AIAgent } from '../../src/main/utils/ai/index';
import { parseAndPrintResult } from './test-utils';

async function main() {
  console.log('正在初始化 AI Agent...');
  const agent = AIAgent.getInstance();

  const prompt = '请查询壁纸列表，并随机切换一个图片壁纸';
  console.log(`\n用户输入: ${prompt}\n`);

  try {
    const result = await agent.chat([{ role: 'user', content: prompt }]);

    parseAndPrintResult(result);
  } catch (error) {
    console.error('发生错误:', error);
  }
}

main();
