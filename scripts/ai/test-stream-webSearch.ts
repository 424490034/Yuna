import { AIAgent } from '../../src/main/utils/ai/index';

async function main() {
  console.log('正在初始化 AI Agent...');
  const agent = AIAgent.getInstance();

  const prompt = '请帮我查询今天的热点新闻，并列出新闻出处';
  console.log(`\n用户输入: ${prompt}\n`);

  try {
    const result = await agent.streamChat([{ role: 'user', content: prompt }]);

    console.log('---------- 开始流式输出 ----------');

    // 监听完整流
    for await (const chunk of result.fullStream) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const c = chunk as any;
      switch (c.type) {
        case 'text-delta':
          // In some versions it's .text, in others .textDelta. The error said .text exists.
          process.stdout.write(c.text || c.textDelta || '');
          break;
        case 'tool-call':
          console.log(`\n[工具调用]: ${c.toolName}(${JSON.stringify(c.args)})`);
          break;
        case 'tool-result':
          console.log(
            `\n[工具结果]: ${JSON.stringify(c.result)?.substring?.(0, 100) || '...'}`,
          );
          break;
        case 'reasoning': // Old version?
        case 'reasoning-delta':
          // Usually textDelta for reasoning
          process.stdout.write(c.textDelta || c.text || '');
          break;
        case 'error':
          console.error(`\n[错误]: ${c.error}`);
          break;
      }
    }

    console.log('\n---------- 流式输出结束 ----------');

    // 获取最终生成的完整文本
    const fullText = await result.text;
    console.log('\n---------- 最终文本 ----------');
    console.log(fullText);
  } catch (error) {
    console.error('发生错误:', error);
  }
}

main();
