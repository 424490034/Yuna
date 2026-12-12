/**
 * imageTokensCore — 按维度估算图片输入 token。
 *
 * 本地上下文计数与远端压缩拟合探测两侧必须以同一口径给同一张图计价，
 * 否则一侧认为未越窗、另一侧以越窗拒绝。默认口径按 OpenAI Responses wire 的
 * 平铺规则计价（512px 平铺 + 每平铺 170 token + 基础 85 + ×1.2 乘数），
 * 对已下采样（默认 ≤1568px）的其它 provider 亦是接近的上界估计。
 * 提供 provider/model 身份时按模型目录已确认的厂商 regime 分支计价
 * （OpenAI 32px patch / Anthropic 28px patch / DeepSeek patch / Gemini fixed），
 * 未知 provider 保持默认规则回退。
 * 未知尺寸（不可解码数据 / 远程 URL / provider file id）按该细节档的满预算计。
 */

/** 像素尺寸 */
export interface ImageSize {
  width: number;
  height: number;
}

/** 图片细节档（undefined 视为 provider 默认 auto） */
export type ImageDetail = 'auto' | 'low' | 'high' | 'original' | undefined;

/** 图片计价目标身份（provider/model 规则解析入参） */
export interface ImageTokenTarget {
  /** 目标模型 id（缺省时仅按厂商解析） */
  modelId?: string;
  /** 厂商 id（如 openai / deepseek / google / anthropic） */
  vendorId?: string;
  /** 线路协议（厂商与模型均缺省时用于回退识别） */
  apiProtocol?: string;
  /** 是否官方直连端点（缺省视为直连；自定义 baseUrl 应显式传 false） */
  officialEndpoint?: boolean;
}

/** 图片计价规则 */
export interface ImageTokenRule {
  // info 基础 token（无论平铺数）
  baseTokens: number;
  // info 每平铺单元 token
  tokensPerTile: number;
  // info 平铺单元像素边长
  tileSize: number;
  // info 先缩放到的最长边上限
  maxSide: number;
  // info 再缩放到的最短边目标
  shortSide: number;
  // info 平铺数上限（未知尺寸按此满预算）
  maxTiles: number;
  // info 计费乘数
  multiplier: number;
  // info low 档固定 token
  lowTokens: number;
}

/** 默认规则（镜像 OpenAI Responses wire 的图片平铺计费） */
export const DEFAULT_IMAGE_TOKEN_RULE: ImageTokenRule = {
  baseTokens: 85,
  tokensPerTile: 170,
  tileSize: 512,
  maxSide: 2048,
  shortSide: 768,
  maxTiles: 16,
  multiplier: 1.2,
  lowTokens: 85,
};

/** OpenAI 32px patch 边长（detail 档按 patch 数计费） */
const OPENAI_PATCH_PX = 32;

/** Anthropic 28px patch 边长（视觉 token 数 = 宽 patch × 高 patch） */
const ANTHROPIC_PATCH_PX = 28;

/** OpenAI 细节档尺寸：最长边限制 + 可选 patch 预算 */
export interface OpenAiPatchSizing {
  /** 缩放后最长边上限 */
  maxEdge: number;
  /** patch 数预算（缺省表示保持缩放后的尺寸） */
  patchBudget?: number;
}

/** provider 级图片计价规则（按 regime 区分厂商公式） */
export type ImageTokenizationRule =
  | {
      /** OpenAI 32px patch × 乘数，按 detail 档取不同尺寸 */
      regime: 'openai-patch';
      /** 每 patch 的计费乘数 */
      multiplier: number;
      /** auto 与缺省 detail 采用的档位 */
      auto: 'high' | 'original';
      /** low 档尺寸 */
      low: OpenAiPatchSizing;
      /** high 档尺寸 */
      high: OpenAiPatchSizing;
      /** original 档尺寸 */
      original: OpenAiPatchSizing;
    }
  | {
      /** Anthropic 28px patch，缩放到含 padding 的边长与视觉 token 预算内 */
      regime: 'anthropic-patch';
      /** padding 后最长边上限 */
      maxEdge: number;
      /** 每图视觉 token 预算 */
      maxTokens: number;
    }
  | {
      /** DeepSeek ViT patch 按 downsample² 合并成一个 token，另计行尾换行与两个分隔符 */
      regime: 'deepseek-patch';
      /** ViT patch 边长 */
      patchSize: number;
      /** 每轴合并的 patch 数 */
      downsample: number;
      /** 每图 token 预算（含布局 token） */
      maxTokens: number;
      /** 小于该像素面积时先放大 */
      minPixels: number;
    }
  | {
      /** 与像素无关的固定每图预算（Gemini 3 media_resolution） */
      regime: 'fixed';
      /** 每图固定 token 数 */
      tokens: number;
    };

/**
 * OpenAI 平铺规则（兼容线路缺省规则）：
 * OpenAI 兼容线路按 GPT-5.5 口径，32px patch × 1.2，auto 按 original 计算。
 * 来源：模型目录 image-tokenization 线路回退（providers/image-tokenization.kdl）。
 */
const OPENAI_PATCH_RULE: ImageTokenizationRule = {
  regime: 'openai-patch',
  multiplier: 1.2,
  auto: 'original',
  low: { maxEdge: 512 },
  high: { maxEdge: 2048, patchBudget: 2500 },
  original: { maxEdge: 6000, patchBudget: 10000 },
};

/**
 * Anthropic 高分辨率档：28px patch，最长边 2576、每图视觉 token 4784。
 * 来源：模型目录 anthropic 族 image-tokenization（Claude 4.7+ 已验证档）。
 */
const ANTHROPIC_PATCH_RULE: ImageTokenizationRule = {
  regime: 'anthropic-patch',
  maxEdge: 2576,
  maxTokens: 4784,
};

/**
 * DeepSeek V4.1 Flash 视觉编码：patch 14、3×3 合并、每图 1024 token、最小像素 295936。
 * 来源：模型目录 deepseek flash 族 image-tokenization（已验证档）。
 */
const DEEPSEEK_PATCH_RULE: ImageTokenizationRule = {
  regime: 'deepseek-patch',
  patchSize: 14,
  downsample: 3,
  maxTokens: 1024,
  minPixels: 295_936,
};

/**
 * Gemini 3+ 固定媒体分辨率档：每图 1120 token（HIGH）。
 * 来源：模型目录 gemini 族 revision >=3 image-tokenization 与 Google 线路回退。
 */
const GEMINI_FIXED_RULE: ImageTokenizationRule = {
  regime: 'fixed',
  tokens: 1120,
};

/** 计划直连 Interactions 端点每图固定 1089 视觉 token（用户计划按此口径出账） */
const GOOGLE_INTERACTIONS_FIXED_TOKENS = 1089;

/** 计划直连端点按 1089 计费的模型前缀（Gemini 4 全系与 3.5 Flash-Lite） */
const GOOGLE_INTERACTIONS_FIXED_MODEL_PREFIXES: readonly string[] = [
  'gemini-4-',
  'gemini-3.5-flash-lite',
];

/**
 * 解析端点作用域的固定计费规则：仅计划直连 Interactions 端点上的指定模型
 * 按每图 1089 计费；自定义端点或其他模型返回 undefined，由通用厂商规则回退，
 * 避免把计划直连口径错套到网关/其他线路。
 */
function resolveEndpointScopedFixedRule(
  protocol: string,
  model: string,
  officialEndpoint: boolean,
): ImageTokenizationRule | undefined {
  if (!officialEndpoint || protocol !== 'google-interactions') {
    return undefined;
  }
  const matched = GOOGLE_INTERACTIONS_FIXED_MODEL_PREFIXES.some((prefix) => model.startsWith(prefix));
  return matched ? { regime: 'fixed', tokens: GOOGLE_INTERACTIONS_FIXED_TOKENS } : undefined;
}

/** 归一化身份标识（小写去空白，避免大小写导致规则失配） */
function normalizeIdentity(value: string | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

/**
 * 解析 provider/model 的图片计价规则。
 *
 * 只对已确认的厂商/模型线生效；未知 provider 返回 undefined，由调用方回退默认规则，
 * 避免臆造未确认的计费口径。
 *
 * @param target 目标身份
 * @returns 命中的规则或 undefined
 */
export function resolveImageTokenizationRule(
  target: ImageTokenTarget | undefined,
): ImageTokenizationRule | undefined {
  if (!target) {
    return undefined;
  }
  const vendor = normalizeIdentity(target.vendorId);
  const model = normalizeIdentity(target.modelId);
  const protocol = normalizeIdentity(target.apiProtocol);
  // info 端点作用域优先：计划直连 Interactions 端点按每图 1089 计费
  const endpointRule = resolveEndpointScopedFixedRule(
    protocol,
    model,
    target.officialEndpoint !== false,
  );
  if (endpointRule) {
    return endpointRule;
  }
  // info DeepSeek：V4.1 Flash 视觉规则已确认；同厂视觉线沿用同一编码族
  if (vendor === 'deepseek' || model.startsWith('deepseek')) {
    return DEEPSEEK_PATCH_RULE;
  }
  // info Gemini：3+ 固定 1120；Google 原生线路回退同为固定档
  if (
    vendor === 'gemini' ||
    vendor === 'google' ||
    protocol === 'google-generative-ai' ||
    protocol === 'google-vertex' ||
    model.startsWith('gemini')
  ) {
    return GEMINI_FIXED_RULE;
  }
  // info Anthropic：Claude 高分辨率档（28px patch + 4784 token 预算）
  if (
    vendor === 'anthropic' ||
    protocol === 'anthropic-messages' ||
    model.startsWith('claude')
  ) {
    return ANTHROPIC_PATCH_RULE;
  }
  // info OpenAI：32px patch × 1.2；仅显式 OpenAI 身份命中，未知厂商保持默认规则
  if (
    vendor === 'openai' ||
    model.startsWith('gpt-') ||
    model.startsWith('chatgpt-') ||
    model.startsWith('o1') ||
    model.startsWith('o3') ||
    model.startsWith('o4')
  ) {
    return OPENAI_PATCH_RULE;
  }
  return undefined;
}

// info 未知尺寸：大于任一细节档的像素上界，从而按满平铺预算计
const UNKNOWN_SIZE: ImageSize = { width: 65_535, height: 65_535 };

/** 按最长边等比缩小（只缩不放） */
function fitLongEdge(size: ImageSize, maxEdge: number): ImageSize {
  const longest = Math.max(size.width, size.height);
  if (longest <= maxEdge) {
    return size;
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

/** 覆盖的 32px patch 数（不足一个 patch 也算一个） */
function openAiPatchCount(size: ImageSize): number {
  return Math.ceil(size.width / OPENAI_PATCH_PX) * Math.ceil(size.height / OPENAI_PATCH_PX);
}

/** 归一 detail 到 OpenAI 实际档位（auto/缺省跟随规则 auto） */
function openAiLevel(
  rule: Extract<ImageTokenizationRule, { regime: 'openai-patch' }>,
  detail: ImageDetail,
): 'low' | 'high' | 'original' {
  return detail === 'low' || detail === 'high' || detail === 'original' ? detail : rule.auto;
}

/** OpenAI 单档缩放：先限最长边，再按 patch 预算压缩尺寸 */
function openAiResize(size: ImageSize, sizing: OpenAiPatchSizing): ImageSize {
  const fitted = fitLongEdge(size, sizing.maxEdge);
  const budget = sizing.patchBudget;
  if (budget === undefined || openAiPatchCount(fitted) <= budget) {
    return fitted;
  }
  const { width, height } = fitted;
  const shrink = Math.sqrt((OPENAI_PATCH_PX * OPENAI_PATCH_PX * budget) / (width * height));
  const scaledW = (width * shrink) / OPENAI_PATCH_PX;
  const scaledH = (height * shrink) / OPENAI_PATCH_PX;
  const adjusted = shrink * Math.min(Math.floor(scaledW) / scaledW, Math.floor(scaledH) / scaledH);
  return { width: Math.floor(width * adjusted), height: Math.floor(height * adjusted) };
}

/** 单档实际计费 patch 数（不超过预算） */
function openAiPatches(size: ImageSize, sizing: OpenAiPatchSizing): number {
  const resized = openAiResize(size, sizing);
  const budget = sizing.patchBudget;
  if (budget === undefined) {
    return openAiPatchCount(resized);
  }
  if (resized.width <= 0 || resized.height <= 0) {
    return budget;
  }
  return Math.min(budget, openAiPatchCount(resized));
}

/** 四舍五入到偶数（半数向偶数舍入） */
function roundTiesToEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor !== 0.5) {
    return Math.round(value);
  }
  return floor % 2 === 0 ? floor : floor + 1;
}

/** 沿单边覆盖的 28px patch 数（不足一个 patch 也算一个） */
function anthropicPatches(edge: number): number {
  return Math.ceil(edge / ANTHROPIC_PATCH_PX);
}

/** Anthropic 缩放：在边长与视觉 token 预算内取最大等比例尺寸 */
function anthropicResize(size: ImageSize, maxEdge: number, maxTokens: number): ImageSize {
  const long = Math.max(size.width, size.height);
  const shortSide = Math.min(size.width, size.height);
  const aspect = long / shortSide;
  const fits = (l: number, s: number): boolean =>
    anthropicPatches(l) * ANTHROPIC_PATCH_PX <= maxEdge &&
    anthropicPatches(s) * ANTHROPIC_PATCH_PX <= maxEdge &&
    anthropicPatches(l) * anthropicPatches(s) <= maxTokens;
  const short = (l: number): number => Math.max(roundTiesToEven(l / aspect), 1);
  if (fits(long, shortSide)) {
    return size;
  }
  let lo = 1;
  let hi = long;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, short(mid))) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return size.width >= size.height
    ? { width: lo, height: short(lo) }
    : { width: short(lo), height: lo };
}

/** DeepSeek 网格 token：合并 token + 每行一个换行 + 两个分隔符 */
function deepseekGridTokens(
  size: ImageSize,
  rule: Extract<ImageTokenizationRule, { regime: 'deepseek-patch' }>,
): number {
  const rows = Math.ceil(Math.ceil(size.height / rule.patchSize) / rule.downsample);
  const cols = Math.ceil(Math.ceil(size.width / rule.patchSize) / rule.downsample);
  return rows * (cols + 1) + 2;
}

/** DeepSeek 缩放：先放大到最小像素，再压缩到 token 预算内的整数 patch 网格 */
function deepseekResize(
  size: ImageSize,
  rule: Extract<ImageTokenizationRule, { regime: 'deepseek-patch' }>,
): ImageSize {
  const { patchSize, downsample, maxTokens, minPixels } = rule;
  const cell = patchSize * downsample;
  let { width, height } = size;
  if (width * height < minPixels) {
    const scale = Math.sqrt(minPixels / (width * height));
    width = Math.trunc(width * scale);
    height = Math.trunc(height * scale);
  }
  if (deepseekGridTokens({ width, height }, rule) <= maxTokens) {
    return { width, height };
  }
  const aspect = height / width;
  const maxCols = Math.sqrt((maxTokens - 2) / aspect + 0.25) - 0.5;
  const maxRows = maxCols * aspect;
  if (maxCols < 1) {
    return { width: cell, height: Math.floor((maxTokens - 2) / 2) * cell };
  }
  if (maxRows < 1) {
    return { width: (maxTokens - 3) * cell, height: cell };
  }
  const beta = Math.min((Math.floor(maxCols) * cell) / width, (Math.floor(maxRows) * cell) / height);
  return {
    width: Math.floor((width * beta) / patchSize) * patchSize,
    height: Math.floor((height * beta) / patchSize) * patchSize,
  };
}

/**
 * 按 provider 规则计算单张图片 token。
 *
 * @param rule provider 计价规则
 * @param size 像素尺寸
 * @param detail 细节档（仅 openai-patch 读取）
 * @returns token 数
 */
export function imageTokensForRule(
  rule: ImageTokenizationRule,
  size: ImageSize,
  detail?: ImageDetail,
): number {
  switch (rule.regime) {
    case 'fixed':
      return rule.tokens;
    case 'openai-patch':
      return Math.ceil(openAiPatches(size, rule[openAiLevel(rule, detail)]) * rule.multiplier);
    case 'anthropic-patch': {
      const resized = anthropicResize(size, rule.maxEdge, rule.maxTokens);
      return anthropicPatches(resized.width) * anthropicPatches(resized.height);
    }
    case 'deepseek-patch':
      return deepseekGridTokens(deepseekResize(size, rule), rule);
  }
  // info 联合类型已穷尽，此返回仅为满足控制流分析
  return 0;
}

/**
 * 解析目标 provider 对未知尺寸图片（image_ref / 远程 URL / file id）的保守 token 预算。
 * 未知 provider 返回 undefined，由调用方回退既有固定档。
 *
 * @param target 目标身份
 * @returns 未知尺寸下的每图 token，或 undefined
 */
export function resolveUnknownImageTokens(target: ImageTokenTarget | undefined): number | undefined {
  if (!resolveImageTokenizationRule(target)) {
    return undefined;
  }
  return estimateImageTokens(null, 'low', undefined, target);
}

// info 缩放：先限制最长边，再把最短边放大到目标（不改变宽高比）
function scaleToFit(size: ImageSize, rule: ImageTokenRule): ImageSize {
  let { width, height } = size;
  const longest = Math.max(width, height);
  if (longest > rule.maxSide) {
    const factor = rule.maxSide / longest;
    width = Math.round(width * factor);
    height = Math.round(height * factor);
  }
  const shortest = Math.min(width, height);
  if (shortest > 0 && shortest < rule.shortSide) {
    const factor = rule.shortSide / shortest;
    width = Math.round(width * factor);
    height = Math.round(height * factor);
  }
  return { width, height };
}

/**
 * 单张图片的估算输入 token。未知尺寸（不可解码 / 远程 URL / file id）按细节档满预算计。
 *
 * 提供 target 且命中已确认的 provider/model 规则时按厂商 regime 计价；
 * 未命中（未知 provider / 无 target）回退 rule（缺省为既有 OpenAI 平铺默认规则），
 * 保证旧调用结果不变。
 *
 * @param size 像素尺寸
 * @param detail 细节档
 * @param rule 默认回退规则（未知 provider 时使用）
 * @param target provider/model 身份
 * @returns token 数
 */
export function estimateImageTokens(
  size: ImageSize | null | undefined,
  detail?: ImageDetail,
  rule: ImageTokenRule = DEFAULT_IMAGE_TOKEN_RULE,
  target?: ImageTokenTarget,
): number {
  const usable = size && size.width > 0 && size.height > 0 ? size : UNKNOWN_SIZE;
  const providerRule = resolveImageTokenizationRule(target);
  if (providerRule) {
    return imageTokensForRule(providerRule, usable, detail);
  }
  if (detail === 'low') return rule.lowTokens;
  const scaled = scaleToFit(usable, rule);
  const tiles = Math.min(
    rule.maxTiles,
    Math.ceil(scaled.width / rule.tileSize) * Math.ceil(scaled.height / rule.tileSize),
  );
  return Math.ceil((rule.baseTokens + rule.tokensPerTile * tiles) * rule.multiplier);
}

// info 够到达典型 EXIF/ICC 段之后的 JPEG SOF 标记；PNG/GIF/WebP 仅需前 30 字节。取 4 的倍数以匹配 base64
const HEADER_BASE64_CHARS = 4 * Math.ceil((64 * 1024) / 3);

// info 从 PNG 头解析尺寸（IHDR 位于偏移 16）
function pngSize(buffer: Buffer): ImageSize | null {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// info 从 GIF 头解析尺寸（逻辑屏幕宽高）
function gifSize(buffer: Buffer): ImageSize | null {
  if (buffer.length < 10 || buffer.toString('ascii', 0, 3) !== 'GIF') return null;
  return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
}

// info 从 JPEG 头扫描 SOF 标记解析尺寸
function jpegSize(buffer: Buffer): ImageSize | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buffer[offset + 1];
    // info SOF0-SOF15（排除 DHT/JPG/DAC）
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        width: buffer.readUInt16BE(offset + 7),
        height: buffer.readUInt16BE(offset + 5),
      };
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length <= 0) return null;
    offset += 2 + length;
  }
  return null;
}

// info 从 WebP 头解析尺寸（VP8 / VP8L / VP8X）
function webpSize(buffer: Buffer): ImageSize | null {
  if (
    buffer.length < 30 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return null;
  }
  const fourcc = buffer.toString('ascii', 12, 16);
  if (fourcc === 'VP8X') {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    return { width, height };
  }
  if (fourcc === 'VP8 ') {
    return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  }
  if (fourcc === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

/**
 * 从 base64 图片数据的头部解析像素尺寸，无法识别返回 null。
 * 仅解码头部（≤64KB）以覆盖带 EXIF/ICC 段的 JPEG。
 */
export function base64ImageSize(base64: string): ImageSize | null {
  if (base64.length === 0) return null;
  const header = Buffer.from(base64.slice(0, HEADER_BASE64_CHARS), 'base64');
  return (
    pngSize(header) ?? gifSize(header) ?? jpegSize(header) ?? webpSize(header) ?? null
  );
}

/** `data:<mime>;base64,` URL 的像素尺寸，非此类 URL 返回 null */
export function dataUrlImageSize(url: string): ImageSize | null {
  if (!url.startsWith('data:')) return null;
  const comma = url.indexOf(',');
  if (comma < 0 || !url.slice(0, comma).endsWith(';base64')) return null;
  return base64ImageSize(url.slice(comma + 1));
}

