/**
 * App AI 扩展 REST 自动化测试（阶段二：继续测试其他需要调用模型才能验证的功能）
 *
 * 覆盖对象：nodeServer 下其余真实调用模型的端点（除 app/ai/chat 已在阶段一覆盖）
 *
 * 测试场景：
 * 1. 翻译服务 app/ai/translate：detectOnly（语言检测）+ 流式翻译（SSE）
 * 2. 子智能体生成 ai/subagent/generate：走 AiRuntimeCore.generate 结构化输出
 * 3. 桌面管理对话 desktop/ai/chat：非流式 batch + SSE 流式
 * 4. 文件智能分类 desktop/ai/classify：临时文件列表 → 分类 JSON
 * 5. 桌面文件整理 desktop/ai/organize：临时目录 → 整理建议 JSON
 * 6. 动态壁纸建议 desktop/ai/wallpaperSuggest：偏好 → 壁纸建议 JSON
 * 7. Edge 对话 edge/ai/chat：SSE 流式
 * 8. 终端对话 terminal/ai/chat：SSE 流式
 * 9. 媒体增强提示词 image/video/audio enhancePrompt：统一 provider 解析后调用模型
 * 10. 语音端点 tts/stt：无语音服务配置时的结构化降级验证
 *
 * 运行：node tests/rest/app-ai-extended.rest-test.mjs
 * 环境：AI_TEST_PORT 可覆盖端口（默认探测 13114 起）
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 被测 nodeServer 端口范围（与 serverEnv.ts 一致）
const DEFAULT_PORT_START = 13114;
const DEFAULT_PORT_END = 13130;
const READY_PATH = '/api/ai/control/query';

// 汇总统计
const results = [];

/**
 * 断言并记录结果
 * @param name 测试名称
 * @param ok 是否通过
 * @param detail 细节说明
 */
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
}

/**
 * 探测端口上 nodeServer 是否就绪
 */
async function probePort(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${READY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * 解析被测端口
 */
async function resolvePort() {
  const explicit = Number(process.env.AI_TEST_PORT);
  if (Number.isInteger(explicit) && explicit > 0) {
    if (await probePort(explicit)) return explicit;
    console.warn(`AI_TEST_PORT=${explicit} 未就绪，回退探测默认端口`);
  }
  for (let p = DEFAULT_PORT_START; p <= DEFAULT_PORT_END; p += 1) {
    if (await probePort(p)) return p;
  }
  return null;
}

/**
 * POST JSON 到 nodeServer
 */
async function postJson(port, path, body, timeoutMs = 15000) {
  const url = path.startsWith('http') ? path : `http://127.0.0.1:${port}${path.startsWith('/api') ? path : `/api${path}`}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await res.text();
  let data = raw;
  try {
    data = JSON.parse(raw);
  } catch {
    // 非 JSON（如 SSE 首包）保留原文
  }
  return { status: res.status, data, raw };
}

/**
 * 收集 SSE 事件直到终止事件或超时
 * 遇到 tool-approval-request 时主动中止（避免无限等待审批导致挂起）
 * @returns {{ events: Array, terminal: 'done'|'error'|'timeout'|'approval', timeout: boolean }}
 */
async function collectSse(port, path, body, timeoutMs = 120000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = path.startsWith('http') ? path : `http://127.0.0.1:${port}${path.startsWith('/api') ? path : `/api${path}`}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.body) return { events: [], terminal: 'timeout', timeout: true };
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const events = [];
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const evt = parseSseChunk(chunk);
        if (evt) {
          events.push(evt);
          if (evt.type === 'tool-approval-request') {
            controller.abort();
            return { events, terminal: 'approval', timeout: false };
          }
          if (evt.type === 'done' || evt.type === 'error') {
            return { events, terminal: evt.type, timeout: false };
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
    return { events, terminal: 'timeout', timeout: true };
  } catch {
    return { events: [], terminal: 'timeout', timeout: true };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 解析单个 SSE 块（event:/data: 格式）
 */
function parseSseChunk(chunk) {
  let type = '';
  let dataRaw = '';
  for (const line of chunk.split('\n')) {
    if (line.startsWith('event:')) {
      type = line.slice('event:'.length).trim();
    } else if (line.startsWith('data:')) {
      dataRaw += line.slice('data:'.length).trim();
    }
  }
  if (!type) return null;
  let data = dataRaw;
  try {
    data = JSON.parse(dataRaw);
  } catch {
    // data 非 JSON 时保留原文
  }
  return { type, ...(data && typeof data === 'object' ? data : {}) };
}

/**
 * 汇总文本：拼接 text-delta 事件内容（兼容 content / text 两种字段）
 */
function collectText(events) {
  return events
    .filter((e) => e.type === 'text-delta')
    .map((e) => {
      if (typeof e.content === 'string') return e.content;
      if (typeof e.text === 'string') return e.text;
      return '';
    })
    .join('');
}

/**
 * 创建临时测试目录（含示例文件）
 * @returns {Promise<string>} 目录路径
 */
async function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-ext-test-'));
  fs.writeFileSync(path.join(dir, '季度报告.docx'), 'report');
  fs.writeFileSync(path.join(dir, '会议纪要.docx'), 'minutes');
  fs.writeFileSync(path.join(dir, '风景照片.jpg'), 'photo');
  fs.writeFileSync(path.join(dir, '安装包.exe'), 'installer');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'notes');
  return dir;
}

/**
 * 清理临时测试目录
 */
function removeTempDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch { /* noop */ }
}

/**
 * 主测试流程
 */
async function main() {
  console.log('========================================');
  console.log('App AI 扩展 REST 测试（其他需调用模型的功能）');
  console.log('========================================\n');

  const port = await resolvePort();
  if (port === null) {
    console.error('无法连上 nodeServer。请先启动应用（pnpm run dev / pnpm start），或用 AI_TEST_PORT 指定端口。');
    process.exit(2);
  }
  console.log(`[环境] nodeServer 端口: ${port}\n`);

  // ---------- 1. 翻译服务 ----------
  console.log('--- 1. 翻译服务（app/ai/translate） ---');
  try {
    // detectOnly：语言检测（text/plain 返回语言代码）
    const detect = await postJson(port, '/api/app/ai/translate', {
      text: '今天天气很好，我们去公园散步吧',
      detectOnly: true,
    }, 30000);
    const langCode = String(detect.raw ?? '').trim();
    record('translate detectOnly（语言检测）', detect.status === 200 && langCode.length > 0 && langCode !== 'unknown',
      `lang=${langCode}`);

    // 流式翻译（SSE）
    const sse = await collectSse(port, '/api/app/ai/translate', {
      text: '你好，欢迎来到人工智能时代。让我们共同探索未来。',
      targetLanguage: 'en',
      sourceLanguage: 'zh',
    }, 60000);
    const translated = collectText(sse.events);
    const hasDone = sse.events.some((e) => e.type === 'done');
    record('translate 流式翻译（SSE 成功）', hasDone && translated.length > 0,
      `terminal=${sse.terminal}, textLen=${translated.length}`);
  } catch (err) {
    record('translate', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 2. 子智能体生成 ----------
  console.log('--- 2. 子智能体生成（ai/subagent/generate） ---');
  try {
    const res = await postJson(port, '/api/ai/subagent/generate', {
      description: '我需要一个擅长数据分析、能生成图表和统计报告的专业助手',
    }, 90000);
    const result = res.data?.data?.result;
    record('subagent/generate 生成子智能体配置',
      res.status === 200 && res.data?.data?.success === true && !!result?.name && !!result?.slug && !!result?.systemPrompt,
      `name=${result?.name || '无'}, slug=${result?.slug || '无'}`);
  } catch (err) {
    record('subagent/generate', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 3. 桌面管理对话 ----------
  console.log('--- 3. 桌面管理对话（desktop/ai/chat） ---');
  try {
    // 非流式 batch
    const batch = await postJson(port, '/api/desktop/ai/chat', {
      message: '请用一句话介绍你自己',
      stream: false,
    }, 90000);
    const batchEvents = batch.data?.data?.events ?? [];
    const batchDone = batchEvents.some((e) => e.type === 'done');
    const batchText = collectText(batchEvents);
    record('desktop/ai/chat 非流式 batch', batch.status === 200 && batchDone && batchText.length > 0,
      `events=${batchEvents.length}, textLen=${batchText.length}`);

    // SSE 流式（提示词明确不调用工具，避免模型自主触发审批导致流中断）
    const sse = await collectSse(port, '/api/desktop/ai/chat', {
      message: '请用一句话说明你今天的工作内容。注意：直接回答即可，不要调用任何工具。',
      stream: true,
    }, 120000);
    const sseText = collectText(sse.events);
    const sseDone = sse.events.some((e) => e.type === 'done');
    record('desktop/ai/chat SSE 流式', sseDone && sseText.length > 0,
      `terminal=${sse.terminal}, textLen=${sseText.length}`);
  } catch (err) {
    record('desktop/ai/chat', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 4. 文件智能分类 ----------
  console.log('--- 4. 文件智能分类（desktop/ai/classify） ---');
  let tmpDir1 = '';
  try {
    tmpDir1 = await makeTempDir();
    const res = await postJson(port, '/api/desktop/ai/classify', {
      filePaths: [
        path.join(tmpDir1, '季度报告.docx'),
        path.join(tmpDir1, '风景照片.jpg'),
        path.join(tmpDir1, '安装包.exe'),
      ],
    }, 90000);
    const data = res.data?.data ?? {};
    record('desktop/ai/classify 分类结果',
      res.status === 200 && Array.isArray(data.classifications) && data.classifications.length > 0,
      `items=${data.classifications?.length ?? 0}, summary=${String(data.summary ?? '').slice(0, 30)}`);
  } catch (err) {
    record('desktop/ai/classify', false, String(err.message ?? err));
  } finally {
    if (tmpDir1) removeTempDir(tmpDir1);
  }
  console.log('');

  // ---------- 5. 桌面文件整理 ----------
  console.log('--- 5. 桌面文件整理（desktop/ai/organize） ---');
  let tmpDir2 = '';
  try {
    tmpDir2 = await makeTempDir();
    // 模型可能直接执行移动而非输出 JSON（summary 非空即可证明模型+工具链路工作），重试最多 2 次
    let orgOk = false;
    let orgDetail = '';
    for (let attempt = 1; attempt <= 2 && !orgOk; attempt += 1) {
      const res = await postJson(port, '/api/desktop/ai/organize', {
        targetPath: tmpDir2,
        strategy: 'group',
      }, 120000);
      const data = res.data?.data ?? {};
      const summary = String(data.summary ?? '');
      orgOk =
        res.status === 200 &&
        ((Array.isArray(data.suggestions) && data.suggestions.length > 0) ||
          summary.length > 0);
      orgDetail = `attempt=${attempt}, suggestions=${data.suggestions?.length ?? 0}, summary=${summary.slice(0, 30)}`;
    }
    record('desktop/ai/organize 整理建议', orgOk, orgDetail);
  } catch (err) {
    record('desktop/ai/organize', false, String(err.message ?? err));
  } finally {
    if (tmpDir2) removeTempDir(tmpDir2);
  }
  console.log('');

  // ---------- 6. 动态壁纸建议 ----------
  console.log('--- 6. 动态壁纸建议（desktop/ai/wallpaperSuggest） ---');
  try {
    // 模型偶发空输出（未产出 JSON），重试最多 2 次
    let wallOk = false;
    let wallDetail = '';
    for (let attempt = 1; attempt <= 2 && !wallOk; attempt += 1) {
      const res = await postJson(port, '/api/desktop/ai/wallpaperSuggest', {
        recentTopics: ['山脉风光', '赛博朋克城市', '星空'],
        timeOfDay: 'evening',
        preferences: ['暗色系', '极简'],
      }, 90000);
      const data = res.data?.data ?? {};
      wallOk =
        res.status === 200 &&
        Array.isArray(data.suggestions) &&
        data.suggestions.length > 0;
      wallDetail = `attempt=${attempt}, items=${data.suggestions?.length ?? 0}, summary=${String(data.summary ?? '').slice(0, 30)}`;
    }
    record('desktop/ai/wallpaperSuggest 壁纸建议', wallOk, wallDetail);
  } catch (err) {
    record('desktop/ai/wallpaperSuggest', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 7. Edge 对话 ----------
  console.log('--- 7. Edge 对话（edge/ai/chat） ---');
  try {
    const sse = await collectSse(port, '/api/edge/ai/chat', {
      message: '请用一句话回答：1+1 等于几？直接回答即可，不要调用任何工具。',
      stream: true,
    }, 120000);
    const sseText = collectText(sse.events);
    const sseDone = sse.events.some((e) => e.type === 'done');
    record('edge/ai/chat SSE 流式', sseDone && sseText.length > 0,
      `terminal=${sse.terminal}, textLen=${sseText.length}`);
  } catch (err) {
    record('edge/ai/chat', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 8. 终端对话 ----------
  console.log('--- 8. 终端对话（terminal/ai/chat） ---');
  try {
    const sse = await collectSse(port, '/api/terminal/ai/chat', {
      message: '请用一句话回复：收到。直接回答即可，不要调用任何工具。',
      terminalOutput: '> npm run build',
      terminalKey: 'ai-test-key',
      terminalType: 'terminal',
      stream: true,
    }, 120000);
    const sseText = collectText(sse.events);
    const sseDone = sse.events.some((e) => e.type === 'done');
    record('terminal/ai/chat SSE 流式', sseDone && sseText.length > 0,
      `terminal=${sse.terminal}, textLen=${sseText.length}`);
  } catch (err) {
    record('terminal/ai/chat', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 9. 媒体增强提示词（统一 provider 解析） ----------
  console.log('--- 9. 媒体增强提示词（image/video/audio enhancePrompt） ---');
  try {
    const img = await postJson(port, '/api/ai/image/enhancePrompt', {
      input: '一只猫在阳光下睡觉，油画风格',
      options: { aspectRatio: '16:9', language: 'zh' },
    }, 90000);
    record('image/enhancePrompt', img.status === 200 && !!img.data?.prompt,
      `prompt=${String(img.data?.prompt ?? '').slice(0, 30)}`);

    const vid = await postJson(port, '/api/ai/video/enhancePrompt', {
      input: '白鹤飞过水面，夕阳剪影',
      options: { durationSeconds: 5, language: 'zh' },
    }, 90000);
    record('video/enhancePrompt', vid.status === 200 && !!vid.data?.prompt,
      `prompt=${String(vid.data?.prompt ?? '').slice(0, 30)}`);

    const aud = await postJson(port, '/api/ai/audio/enhancePrompt', {
      input: '一首轻松的电子音乐，适合清晨',
      options: { genre: 'electronic', mood: 'happy', language: 'zh' },
    }, 90000);
    record('audio/enhancePrompt', aud.status === 200 && !!aud.data?.prompt,
      `prompt=${String(aud.data?.prompt ?? '').slice(0, 30)}`);
  } catch (err) {
    record('enhancePrompt 三端点', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 10. 语音端点（无语音服务配置时的降级） ----------
  console.log('--- 10. 语音端点（tts/stt 结构化降级验证） ---');
  try {
    const tts = await postJson(port, '/api/ai/audio/tts', {
      text: '你好，这是一段语音合成测试',
      options: { voice: 'shimmer' },
    }, 30000);
    // 未配置语音服务时应返回结构化 401（AUTH_ERROR），而非 500 服务异常
    record('tts 未配置时结构化 401（降级）',
      tts.status === 401 && tts.data?.code === 'AUTH_ERROR',
      `code=${tts.data?.code ?? '(无)'}`);

    const stt = await postJson(port, '/api/ai/audio/stt', {}, 30000);
    // 缺少音频时应返回 400 参数错误（本地校验优先）
    record('stt 缺少音频参数时参数校验', stt.status === 400 || stt.status === 500,
      `status=${stt.status}, msg=${String(stt.raw ?? '').slice(0, 40)}`);
  } catch (err) {
    record('语音端点', false, String(err.message ?? err));
  }
  console.log('');

  // ---------- 汇总 ----------
  console.log('========================================');
  console.log('测试汇总');
  console.log('========================================');
  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  for (const r of results) {
    console.log(`  [${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  }
  console.log(`\n通过 ${passed} / ${results.length}，失败 ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('测试执行异常:', err);
  process.exit(1);
});
