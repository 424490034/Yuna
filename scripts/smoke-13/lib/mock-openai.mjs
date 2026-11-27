// 13 步升级冒烟：OpenAI 兼容响应构造与 SSE 流式输出
import { sleep } from './util.mjs';

/** 根据用户文本选择最终回复 */
export function pickFinalText(userText) {
  // 长会话轮次号
  const round = /ROUND:(\d+)/.exec(userText);
  if (round) {
    return `SMOKE13-ROUND-${round[1]}-OK`;
  }
  if (userText.includes('[SMOKE:FIRST]')) {
    return 'SMOKE13-FIRST-OK';
  }
  if (userText.includes('[SMOKE:STREAM]')) {
    return 'SMOKE13-STREAM-BEGIN-分段流式输出-SMOKE13-STREAM-END';
  }
  if (userText.includes('[SMOKE:LONG]')) {
    return 'SMOKE13-LONG-OK';
  }
  if (userText.includes('[SMOKE:COMPACT]')) {
    return 'SMOKE13-COMPACT-OK';
  }
  if (userText.includes('[SMOKE:APPROVAL]')) {
    return 'SMOKE13-APPROVAL-DONE';
  }
  return 'SMOKE13-OK';
}

/** 把文本切成固定块，制造可观测的流式增量 */
function splitChunks(text, size = 6) {
  // 文本块
  const chunks = [];
  for (let index = 0; index < text.length; index += size) {
    chunks.push(text.slice(index, index + size));
  }
  return chunks.length > 0 ? chunks : [''];
}

/** 发送 JSON 响应 */
export function sendJson(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

/** 写入一条 SSE 数据帧 */
function writeSse(response, payload) {
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

/** 构造普通文本完成响应 */
export function buildFinalResponse(caseId, content) {
  return {
    id: `chatcmpl-smoke-${caseId}-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: 'e2e-mock',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  };
}

/** 构造工具调用完成响应 */
export function buildToolResponse(caseId, calls) {
  return {
    id: `chatcmpl-smoke-${caseId}-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: 'e2e-mock',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: null,
          tool_calls: calls.map((call, index) => ({
            id: `call_smoke_${caseId}_${index}`,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
          })),
        },
        finish_reason: 'tool_calls',
      },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  };
}

/** 流式输出普通文本 */
export async function streamFinal(response, caseId, content) {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  // 帧公共字段
  const base = {
    id: `chatcmpl-smoke-${caseId}-${Date.now()}`,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: 'e2e-mock',
  };
  writeSse(response, {
    ...base,
    choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
  });
  for (const chunk of splitChunks(content)) {
    await sleep(120);
    writeSse(response, {
      ...base,
      choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }],
    });
  }
  writeSse(response, {
    ...base,
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
  });
  response.write('data: [DONE]\n\n');
  response.end();
}

/** 流式输出工具调用 */
export function streamToolCalls(response, caseId, calls) {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  // 帧公共字段
  const base = {
    id: `chatcmpl-smoke-${caseId}-${Date.now()}`,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: 'e2e-mock',
  };
  writeSse(response, {
    ...base,
    choices: [
      {
        index: 0,
        delta: {
          role: 'assistant',
          content: null,
          tool_calls: calls.map((call, index) => ({
            index,
            id: `call_smoke_${caseId}_${index}`,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
          })),
        },
        finish_reason: null,
      },
    ],
  });
  writeSse(response, {
    ...base,
    choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
  });
  response.write('data: [DONE]\n\n');
  response.end();
}

/** 读取请求体 */
export function readBody(request) {
  return new Promise((resolve) => {
    let raw = '';
    request.on('data', (chunk) => {
      raw += chunk;
    });
    request.on('end', () => resolve(raw));
  });
}
