/** AI 结果类型定义 */
type AiResult = {
  text: string;
  steps?: Array<unknown>;
  reasoningText?: string;
  reasoning?: unknown[];
};

export function parseAndPrintResult(result: AiResult) {
  const res = result as AiResult & Record<string, unknown>;
  const fullText = result.text;
  let thinking = '';
  let _content = fullText;

  // 1. 尝试从 <think 标签提取
  const thinkMatch = fullText.match(/<think([\s\S]*?)<\/think>/);
  if (thinkMatch) {
    thinking = thinkMatch[1].trim();
    _content = fullText.replace(/<think[\s\S]*?<\/think>/, '').trim();
  } else if (res.reasoningText) {
    // 2. 尝试从 reasoningText 提取 (SDK 原生支持)
    thinking = res.reasoningText as string;
  } else if (res.reasoning && (res.reasoning as unknown[]).length > 0) {
    // 3. 尝试从 reasoning 数组提取
    thinking = (res.reasoning as Array<{ type?: string; text?: string }>)
      .map((r: { type?: string; text?: string }) =>
        typeof r === 'string' ? r : r.type === 'text' ? r.text : '',
      )
      .join('\n');
  }

  // 打印思考过程
  if (thinking) {
    console.log('---------- 模型思考过程 ----------');
    console.log(thinking);
    console.log('----------------------------------\n');
  }

  // 打印工具调用
  if (result.steps && result.steps.length > 0) {
    console.log('---------- 工具调用过程 ----------');
    for (let i = 0; i < result.steps.length; i++) {
      const step = result.steps[i];
      const isLastStep = i === result.steps.length - 1;

      // 尝试提取 step 中的 reasoning_content
      const body = (step as Record<string, unknown> & { response?: { body?: { choices?: Array<{ message?: { reasoning_content?: string } }> } } }).response?.body;
      const reasoningContent = body?.choices?.[0]?.message?.reasoning_content;
      if (reasoningContent) {
        console.log('\n[模型思考 (Step)]:');
        console.log(reasoningContent);
      }

      const stepRecord = step as Record<string, unknown>;
      const toolCalls = stepRecord.toolCalls as Array<{ toolName: string; args?: Record<string, unknown> }> | undefined;
      if (toolCalls && toolCalls.length > 0) {
        for (const toolCall of toolCalls) {
          console.log(`调用工具: ${toolCall.toolName}`);
          console.log(`参数: ${JSON.stringify(toolCall.args)}`);
        }
      }
      const toolResults = stepRecord.toolResults as Array<{ toolName: string; result?: unknown }> | undefined;
      if (toolResults && toolResults.length > 0) {
        for (const toolResult of toolResults) {
          console.log(`工具结果 (${toolResult.toolName}):`);
          const resultVal = toolResult.result;
          const resultStr =
            typeof resultVal === 'string'
              ? resultVal
              : JSON.stringify(resultVal, null, 2);

          if (resultStr) {
            console.log(
              resultStr.length > 500
                ? resultStr.substring(0, 500) + '...'
                : resultStr,
            );
          } else {
            console.log('(No result content)');
          }
        }
      }

      // 打印步骤中的普通文本回复
      const stepText = stepRecord.text as string | undefined;
      if (stepText) {
        if (isLastStep) {
          console.log('\n[模型最终输出]:');
        } else {
          console.log('\n[模型思考 (Step Text)]:');
        }
        console.log(stepText);
      }
    }
    console.log('----------------------------------\n');
  }

  // 打印最终结论
  // console.log('---------- 模型最终输出 ----------');
  // console.log(result);
  // console.log('----------------------------------');
}
