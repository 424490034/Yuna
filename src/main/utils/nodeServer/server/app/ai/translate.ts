// info 翻译服务 SSE 流式 handler
// info 接收翻译请求，通过 TranslateService 流式返回翻译结果
// info 支持 detectOnly 标记路由到语言检测
import type { LogicFuncProps } from '../../../router';
import { translateService } from '../../../../aiRuntime/translate';
import { aiLogger } from '../../../../logger';

// info 翻译请求
interface TranslateRequest {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string;
  modelId?: string;
  // info 仅检测语言，不翻译
  detectOnly?: boolean;
}

// info SSE 事件格式
interface SseEvent {
  type: 'text-delta' | 'done' | 'error';
  text?: string;
  message?: string;
  code?: string;
}

type TranslateProps = LogicFuncProps<never, TranslateRequest>;

// info 语言检测（非流式，直接返回语言代码）
async function handleDetectLanguage(requestData: TranslateProps): Promise<void> {
  const {
    requestBody: { body },
    responseBody: res,
  } = requestData;

  if (!body.text) {
    res.status(400).end('缺少必要参数: text');
    return;
  }

  aiLogger.info(
    `[translate] 语言检测请求: modelId=${body.modelId || '默认'}, textLen=${body.text.length}`,
  );

  try {
    const result = await translateService.detectLanguage(
      body.text,
      body.modelId,
    );
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(result ?? 'unknown');
  } catch (error) {
    aiLogger.error(`[translate] 语言检测异常: ${String(error)}`);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('unknown');
  }
}

// info 翻译 SSE 流式响应
async function handleTranslateStream(requestData: TranslateProps): Promise<void> {
  const {
    requestBody: { body },
    responseBody: res,
  } = requestData;

  if (!body.text || !body.targetLanguage) {
    res.status(400).end('缺少必要参数: text, targetLanguage');
    return;
  }

  // info 设置 SSE 响应头
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const abortController = new AbortController();
  res.on('close', () => {
    aiLogger.info('[translate] 客户端断开连接，中止翻译');
    abortController.abort('client-disconnected');
  });

  aiLogger.info(
    `[translate] 翻译请求: targetLanguage=${body.targetLanguage}, ` +
      `modelId=${body.modelId || '默认'}, textLen=${body.text.length}`,
  );

  try {
    // info 流式翻译
    for await (const event of translateService.translate({
      text: body.text,
      targetLanguage: body.targetLanguage,
      sourceLanguage: body.sourceLanguage,
      modelId: body.modelId,
      signal: abortController.signal,
    })) {
      const sseData = JSON.stringify(event);
      res.write(`event: ${event.type}\ndata: ${sseData}\n\n`);

      if (event.type === 'done' || event.type === 'error') {
        break;
      }
    }
  } catch (error) {
    aiLogger.error(`[translate] SSE 流异常: ${String(error)}`);
    const errorEvent: SseEvent = { type: 'error', message: '服务端异常', code: 'SSE_ERROR' };
    res.write(`event: error\ndata: ${JSON.stringify(errorEvent)}\n\n`);
  } finally {
    res.end();
  }
}

// info 翻译入口
export default async function (requestData: TranslateProps) {
  const { requestBody: { body } } = requestData;
  if (body.detectOnly) {
    return handleDetectLanguage(requestData);
  }
  return handleTranslateStream(requestData);
}