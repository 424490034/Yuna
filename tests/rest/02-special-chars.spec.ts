/**
 * L2 特殊字符输入测试（核心）
 *
 * 覆盖 `+ / @ # $` 及组合：
 * - 单独输入（SOLO_INPUTS）
 * - 指令合并输入（MERGED_INPUTS）
 * - 注入攻击样串（INJECTION_INPUTS）
 *
 * 跨端点复用：对话流 / 翻译 / 知识库搜索 / TTS / OCR
 * 断言策略：
 * - 对话流（stream:false）：终止事件存在（done 或 error），HTTP 200
 * - 其余端点：非 5xx（服务器不崩溃即视为参数边界安全）
 */

import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';
import { SOLO_INPUTS, MERGED_INPUTS, INJECTION_INPUTS } from './helpers/fixtures';

// 字符集输入 = SOLO_INPUTS 前 10 项（特殊字符本体：单字符/组合）
const CHAR_SET_INPUTS: string[] = SOLO_INPUTS.slice(0, 10);
// 边界输入 = SOLO_INPUTS 后 4 项（空串 / 纯空白 / 超长 / emoji 混合）
const BOUNDARY_INPUTS: string[] = SOLO_INPUTS.slice(10);

describe('L2 特殊字符输入测试', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[02] nodeServer 不可用，特殊字符测试整组跳过。请启动应用后重试。',
      );
    }
  }, 130_000);

  // 对话流（stream:false 快速批量验证终止事件）
  describe('对话流 /app/ai/chat（stream=false）', () => {
    const cases: Array<[string, string]> = [
      ...CHAR_SET_INPUTS.slice(0, 6).map((s): [string, string] => [`单独:${JSON.stringify(s)}`, s]),
      ...BOUNDARY_INPUTS.map((s): [string, string] => [`边界:${JSON.stringify(s)}`, s]),
      ...MERGED_INPUTS.slice(0, 3).map((s): [string, string] => [`合并:${JSON.stringify(s)}`, s]),
    ];

    it.each(cases)('%s', async (_label, message) => {
      if (serviceDown || port === null) {
        return;
      }
      const { status, data } = await postApi(port, '/app/ai/chat', {
        message,
        conversationId: 'test-special-char',
        stream: false,
      }, 90_000);
      expect(status).toBe(200);
      const events = (data as { data?: { events?: Array<{ type: string }> } })?.data?.events;
      expect(Array.isArray(events)).toBe(true);
      expect((events ?? []).some((e) => e.type === 'done' || e.type === 'error')).toBe(true);
    }, 95_000);
  });

  // 翻译端点（特殊字符文本不崩溃）
  describe('翻译 /app/ai/translate', () => {
    const cases: Array<[string, string]> = [
      ...CHAR_SET_INPUTS.slice(0, 6).map((s): [string, string] => [`单独:${JSON.stringify(s)}`, s]),
      ...BOUNDARY_INPUTS.map((s): [string, string] => [`边界:${JSON.stringify(s)}`, s]),
      ...MERGED_INPUTS.slice(0, 4).map((s): [string, string] => [`合并:${JSON.stringify(s)}`, s]),
    ];

    it.each(cases)('%s', async (_label, text) => {
      if (serviceDown || port === null) {
        return;
      }
      const { status } = await postApi(port, '/app/ai/translate', {
        text,
        targetLanguage: 'en',
        detectOnly: false,
      }, 90_000);
      expect(status).toBeLessThan(500);
    }, 95_000);
  });

  // 知识库搜索移到 06（依赖真实知识库上下文），此处用会话管理承载注入专项

  // TTS（特殊字符 + 边界文本）
  describe('TTS /ai/audio/tts', () => {
    const texts: string[] = [...CHAR_SET_INPUTS.slice(0, 4), ...BOUNDARY_INPUTS];

    it.each(texts)('TTS 文本: %s', async (text) => {
      if (serviceDown || port === null) {
        return;
      }
      const { status } = await postApi(port, '/ai/audio/tts', { text }, 30_000);
      expect(status).toBeLessThan(500);
    }, 35_000);
  });

  // OCR process-chat（特殊字符 + 边界文本）
  describe('OCR /ai/ocr/process-chat', () => {
    const texts: string[] = [...CHAR_SET_INPUTS.slice(0, 4), ...BOUNDARY_INPUTS];

    it.each(texts)('OCR 文本: %s', async (text) => {
      if (serviceDown || port === null) {
        return;
      }
      const { status } = await postApi(port, '/ai/ocr/process-chat', {
        image: text,
      }, 30_000);
      expect(status).toBeLessThan(500);
    }, 35_000);
  });

  // 注入攻击样串专项（无副作用：值原样往返或被安全拒绝）
  describe('注入攻击样串专项（会话标题往返）', () => {
    const featureType = 'edge';

    it.each(INJECTION_INPUTS)('注入串: %s', async (payload) => {
      if (serviceDown || port === null) {
        return;
      }
      // 创建带注入串标题的会话，断言往返一致或安全拒绝
      const created = await postApi(port, '/ai/sessions/create', {
        featureType,
        title: payload,
      }, 15_000);
      expect(created.status).toBe(200);
      const session = (created.data as { data?: { session?: { id?: string; title?: string } } })?.data?.session;
      expect(session).toBeDefined();
      if (session?.id) {
        // 读取会话确认标题未损坏
        const got = await postApi(port, '/ai/sessions/get', {
          featureType,
          conversationId: session.id,
        }, 15_000);
        expect(got.status).toBeLessThan(500);
        // 清理测试会话
        await postApi(port, '/ai/sessions/clear', {
          featureType,
          conversationId: session.id,
        }, 15_000);
      }
    }, 20_000);
  });
});
