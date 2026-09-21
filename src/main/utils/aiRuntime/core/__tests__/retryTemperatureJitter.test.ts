/**
 * @jest-environment node
 */
// info 重试轮次温度抖动单元测试
// info 覆盖：首轮不动 / 重试 +0.05 / 上限钳位 / thinking 与推理模型约束 / 非 JSON body 跳过

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { applyRetryTemperatureJitter } from '../retryTemperatureJitter';

// info 构建 JSON 字符串请求体
function jsonBody(fields: Record<string, unknown>): string {
  return JSON.stringify(fields);
}

// info 从 init.body 解析回对象（body 为 JSON 字符串时）
function parseBody(init: RequestInit): Record<string, unknown> {
  return JSON.parse(init.body as string) as Record<string, unknown>;
}

describe('applyRetryTemperatureJitter', () => {
  describe('首轮不动', () => {
    // info attempt=1 首轮请求不修改 body
    it('首轮不改写 body', () => {
      const init: RequestInit = { body: jsonBody({ temperature: 0.7 }) };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 1);
      expect((parseBody(init) as { temperature: number }).temperature).toBe(0.7);
    });
  });

  describe('重试轮次抖动', () => {
    // info 重试轮 temperature += 0.05
    it('重试轮温度上调 0.05', () => {
      const init: RequestInit = { body: jsonBody({ temperature: 0.7 }) };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect((parseBody(init) as { temperature: number }).temperature).toBe(0.75);
    });

    // info 浮点精度：0.55 + 0.05 = 0.6（而非 0.6000000000000001）
    it('抖动结果规避浮点噪声', () => {
      const init: RequestInit = { body: jsonBody({ temperature: 0.55 }) };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect((parseBody(init) as { temperature: number }).temperature).toBe(0.6);
    });

    // info 其余字段保持不变（就地改写仅动 temperature）
    it('其余请求字段保持不变', () => {
      const init: RequestInit = {
        body: jsonBody({ model: 'gpt-4o', temperature: 0.7, messages: [{ role: 'user', content: 'hi' }] }),
      };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      const body = parseBody(init);
      expect(body.model).toBe('gpt-4o');
      expect(body.messages).toEqual([{ role: 'user', content: 'hi' }]);
    });
  });

  describe('上限钳位', () => {
    // info OpenAI 系上限 2：1.98 → 2
    it('OpenAI 端点温度钳上限 2', () => {
      const init: RequestInit = { body: jsonBody({ temperature: 1.98 }) };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect((parseBody(init) as { temperature: number }).temperature).toBe(2);
    });

    // info Anthropic 官方端点上限 1：0.98 → 1
    it('Anthropic 端点温度钳上限 1', () => {
      const init: RequestInit = { body: jsonBody({ temperature: 0.98 }) };
      applyRetryTemperatureJitter('https://api.anthropic.com/v1/messages', init, 2);
      expect((parseBody(init) as { temperature: number }).temperature).toBe(1);
    });

    // info 第三方 Anthropic 兼容网关（/messages 路径）同样钳 1
    it('/messages 路径按 Anthropic 上限处理', () => {
      const init: RequestInit = { body: jsonBody({ temperature: 0.98 }) };
      applyRetryTemperatureJitter('https://gateway.example.com/v1/messages', init, 2);
      expect((parseBody(init) as { temperature: number }).temperature).toBe(1);
    });

    // info 已达上限（Anthropic 温度 1）→ 抖不动，body 不重写
    it('Anthropic 温度 1 时保持原值', () => {
      const raw = jsonBody({ temperature: 1 });
      const init: RequestInit = { body: raw };
      applyRetryTemperatureJitter('https://api.anthropic.com/v1/messages', init, 2);
      expect(init.body).toBe(raw);
    });
  });

  describe('约束跳过', () => {
    // info Anthropic extended thinking（body.thinking 存在）强制温度=1，不抖动
    it('body 带 thinking 时不抖动', () => {
      const raw = jsonBody({ temperature: 1, thinking: { type: 'enabled', budget_tokens: 1024 } });
      const init: RequestInit = { body: raw };
      applyRetryTemperatureJitter('https://api.anthropic.com/v1/messages', init, 2);
      expect(init.body).toBe(raw);
    });

    // info 推理模型（o 系/gpt-5）温度恒 1，抖动会 400，保持原值
    it('推理模型 temperature=1 时不抖动', () => {
      const raw = jsonBody({ model: 'o3', temperature: 1 });
      const init: RequestInit = { body: raw };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect(init.body).toBe(raw);
    });

    // info gpt-5-chat 为非推理对话模型，接受自定义温度，正常抖动
    it('gpt-5-chat 正常抖动', () => {
      const init: RequestInit = { body: jsonBody({ model: 'gpt-5-chat', temperature: 0.7 }) };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect((parseBody(init) as { temperature: number }).temperature).toBe(0.75);
    });
  });

  describe('不适用 body 跳过', () => {
    // info 非 JSON 字符串 body（如表单编码）→ 跳过不修改
    it('非 JSON body 保持原样', () => {
      const init: RequestInit = { body: 'plain-not-json' };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect(init.body).toBe('plain-not-json');
    });

    // info 无 temperature 字段（embedding 等请求）→ 跳过
    it('无 temperature 字段保持原样', () => {
      const raw = jsonBody({ model: 'text-embedding-3-small', input: 'hello' });
      const init: RequestInit = { body: raw };
      applyRetryTemperatureJitter('https://api.openai.com/v1/embeddings', init, 2);
      expect(init.body).toBe(raw);
    });

    // info temperature 类型非法（字符串）→ 跳过
    it('temperature 非数字时保持原样', () => {
      const raw = jsonBody({ temperature: 'high' });
      const init: RequestInit = { body: raw };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect(init.body).toBe(raw);
    });

    // info JSON 数组 body → 跳过
    it('数组 body 保持原样', () => {
      const init: RequestInit = { body: JSON.stringify([{ temperature: 0.5 }]) };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect(init.body).toBe(JSON.stringify([{ temperature: 0.5 }]));
    });

    // info body 为 null / undefined → 跳过
    it('body 缺失时不抛错', () => {
      const init: RequestInit = {};
      expect(() =>
        applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2),
      ).not.toThrow();
    });
  });

  describe('抖动日志', () => {
    // info 抖动发生时记录 info 日志便于排障
    it('抖动时记录 info 日志', () => {
      const { aiLogger } = jest.requireMock('../../../logger') as {
        aiLogger: { info: jest.Mock };
      };
      aiLogger.info.mockClear();
      const init: RequestInit = { body: jsonBody({ temperature: 0.7 }) };
      applyRetryTemperatureJitter('https://api.openai.com/v1/chat/completions', init, 2);
      expect(aiLogger.info).toHaveBeenCalledTimes(1);
      expect(String(aiLogger.info.mock.calls[0][0])).toContain('0.7 → 0.75');
    });
  });
});
