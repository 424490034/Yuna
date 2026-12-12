/**
 * @jest-environment node
 */
// info imageTokensCore 单元测试：维度估算、未知尺寸满预算、头部尺寸解析
import {
  base64ImageSize,
  dataUrlImageSize,
  estimateImageTokens,
  resolveImageTokenizationRule,
  resolveUnknownImageTokens,
} from '../imageTokensCore';

// info 构造带 PNG 头（IHDR 尺寸）的最小 buffer
function pngBuffer(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32BE(0x89504e47, 0);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

// info 构造带 GIF 头（逻辑屏幕尺寸）的最小 buffer
function gifBuffer(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(10);
  buffer.write('GIF89a', 0, 'ascii');
  buffer.writeUInt16LE(width, 6);
  buffer.writeUInt16LE(height, 8);
  return buffer;
}

describe('estimateImageTokens', () => {
  it('low 档返回固定 token', () => {
    expect(estimateImageTokens({ width: 8000, height: 8000 }, 'low')).toBe(85);
  });

  it('1024×1024 计 4 个平铺', () => {
    expect(estimateImageTokens({ width: 1024, height: 1024 })).toBe(918);
  });

  it('长边超限时先缩放到 maxSide', () => {
    expect(estimateImageTokens({ width: 4096, height: 2048 })).toBe(1734);
  });

  it('未知尺寸按满平铺预算计', () => {
    const full = Math.ceil((85 + 170 * 16) * 1.2);
    expect(estimateImageTokens(null)).toBe(full);
    expect(estimateImageTokens({ width: 0, height: 0 })).toBe(full);
  });
});

// info provider 规则数值来源：模型目录 image-tokenization
// info （OpenAI 32px patch / Anthropic 28px patch / DeepSeek V4.1 Flash patch / Gemini 3+ fixed）
describe('estimateImageTokens provider 规则', () => {
  it('OpenAI 默认按 32px patch × 1.2（auto=original）', () => {
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
        vendorId: 'openai',
      }),
    ).toBe(1229);
  });

  it('OpenAI low 档按 512 最长边计 patch', () => {
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, 'low', undefined, {
        vendorId: 'openai',
      }),
    ).toBe(308);
  });

  it('DeepSeek V4.1 Flash 按 14px patch + 3×3 合并', () => {
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
        vendorId: 'deepseek',
      }),
    ).toBe(652);
    // info 小于 minPixels 时先放大到 295936 像素，再按整数 patch 网格计价
    expect(
      estimateImageTokens({ width: 256, height: 256 }, undefined, undefined, {
        modelId: 'deepseek-v4.1-flash',
      }),
    ).toBe(184);
  });

  it('Gemini 3+ 每图固定 1120 token（与尺寸和细节档无关）', () => {
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
        vendorId: 'gemini',
      }),
    ).toBe(1120);
    expect(
      estimateImageTokens({ width: 8000, height: 8000 }, 'low', undefined, {
        apiProtocol: 'google-generative-ai',
      }),
    ).toBe(1120);
  });

  it('Anthropic 按 28px patch 计视觉 token', () => {
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
        vendorId: 'anthropic',
      }),
    ).toBe(1369);
  });

  it('未知尺寸按 provider 满预算计', () => {
    // info Gemini fixed 与像素无关
    expect(
      estimateImageTokens(null, undefined, undefined, { vendorId: 'google' }),
    ).toBe(1120);
    // info DeepSeek 未知尺寸受每图 1024 token 上限约束
    const deepseekUnknown = estimateImageTokens(null, undefined, undefined, {
      vendorId: 'deepseek',
    });
    expect(deepseekUnknown).toBeGreaterThan(0);
    expect(deepseekUnknown).toBeLessThanOrEqual(1024);
    expect(resolveUnknownImageTokens({ vendorId: 'google' })).toBe(1120);
  });

  it('计划直连 Interactions 端点按每图 1089 计费（仅指定模型）', () => {
    const hydrogen = estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
      vendorId: 'google',
      apiProtocol: 'google-interactions',
      modelId: 'gemini-4-hydrogen',
    });
    expect(hydrogen).toBe(1089);
    // info Flash-Lite 同为 1089，且与尺寸/细节档无关
    expect(
      estimateImageTokens({ width: 8000, height: 8000 }, 'low', undefined, {
        vendorId: 'google',
        apiProtocol: 'google-interactions',
        modelId: 'gemini-3.5-flash-lite',
      }),
    ).toBe(1089);
  });

  it('计划直连的端点/模型作用域外仍回退 1120', () => {
    // info 自定义 baseUrl（非官方直连）不套计划口径
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
        vendorId: 'google',
        apiProtocol: 'google-interactions',
        modelId: 'gemini-4-neon',
        officialEndpoint: false,
      }),
    ).toBe(1120);
    // info 同端点非计划模型回退通用 Gemini 固定档
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
        vendorId: 'google',
        apiProtocol: 'google-interactions',
        modelId: 'gemini-2.5-pro',
      }),
    ).toBe(1120);
    // info 计划模型走非直连协议同样回退
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
        vendorId: 'google',
        apiProtocol: 'google-generative-ai',
        modelId: 'gemini-4-neon',
      }),
    ).toBe(1120);
  });

  it('计划直连未知尺寸图片按每图 1089 计', () => {
    expect(
      resolveUnknownImageTokens({
        vendorId: 'google',
        apiProtocol: 'google-interactions',
        modelId: 'gemini-4-carbon',
      }),
    ).toBe(1089);
  });

  it('未知 provider 回退默认规则（结果与无 target 一致）', () => {
    const defaultTokens = estimateImageTokens({ width: 1024, height: 1024 });
    expect(
      estimateImageTokens({ width: 1024, height: 1024 }, undefined, undefined, {
        vendorId: 'mystery-vendor',
      }),
    ).toBe(defaultTokens);
    expect(resolveImageTokenizationRule({ vendorId: 'mystery-vendor' })).toBeUndefined();
    expect(resolveUnknownImageTokens({ vendorId: 'mystery-vendor' })).toBeUndefined();
  });
});

describe('base64ImageSize', () => {
  it('解析 PNG 头尺寸', () => {
    expect(base64ImageSize(pngBuffer(640, 480).toString('base64'))).toEqual({ width: 640, height: 480 });
  });

  it('解析 GIF 头尺寸', () => {
    expect(base64ImageSize(gifBuffer(320, 240).toString('base64'))).toEqual({ width: 320, height: 240 });
  });

  it('不可识别数据返回 null', () => {
    expect(base64ImageSize('')).toBeNull();
    expect(base64ImageSize(Buffer.from('plain text').toString('base64'))).toBeNull();
  });
});

describe('dataUrlImageSize', () => {
  it('data URL 解析尺寸', () => {
    const url = `data:image/png;base64,${pngBuffer(640, 480).toString('base64')}`;
    expect(dataUrlImageSize(url)).toEqual({ width: 640, height: 480 });
  });

  it('非 data URL 返回 null', () => {
    expect(dataUrlImageSize('https://example.com/a.png')).toBeNull();
  });
});
