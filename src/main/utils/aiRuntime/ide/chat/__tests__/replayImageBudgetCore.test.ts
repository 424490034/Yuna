/**
 * @jest-environment node
 */
/**
 * 历史外置图片回放预算纯核心测试：
 * - 外置引用声明字节解析与单条预留估算
 * - 预扫描按最新向最旧、单图/载荷/请求体/条数多轴筛选
 * - 第二阶段守卫复核实际载荷与剩余预算
 */
import type { ImageBudgetMessageLike } from '../../../core/providerImageBudgetClampCore';
import type { ProviderImageBudgetIdentity } from '../../../core/providerImageBudgetCore';
import {
  createReplayImageBudgetGuard,
  estimateReplayImageReservation,
  parseExternalizedImageDeclaredBytes,
  planReplayImageBudget,
  type ReplayImageBudgetPlan,
} from '../replayImageBudgetCore';

/** 通用 custom openai-completions 网关身份（单图 786,432 字节 / 请求体 20MiB / 条数 20） */
const customIdentity: ProviderImageBudgetIdentity = {
  vendorId: 'custom',
  apiProtocol: 'openai-completions',
  baseUrl: 'https://api.example.com/v1',
};

/** 构造外置图片引用文本 */
function refOf(index: number, rawBytes: number, ext = 'png'): string {
  return `[图片已外置: .yuna/local/tool-results/t/${index}.image.${ext}（${rawBytes} 字节）]`;
}

/** 构造基线文本 user 消息 */
function textBaseline(text = '任务'): ImageBudgetMessageLike[] {
  return [{ role: 'user', content: [{ type: 'text', text }] }];
}

/** 构造带既有内联用户图片的基线消息 */
function baselineWithUserImages(count: number, base64Length: number): ImageBudgetMessageLike[] {
  const data = 'data:image/png;base64,' + 'A'.repeat(base64Length);
  return [
    {
      role: 'user',
      content: [
        { type: 'text', text: '看图' },
        ...Array.from({ length: count }, () => ({ type: 'image', image: data })),
      ],
    },
  ];
}

describe('parseExternalizedImageDeclaredBytes', () => {
  it('解析合法引用尾部声明的字节数', () => {
    expect(parseExternalizedImageDeclaredBytes(refOf(1, 128))).toBe(128);
    expect(parseExternalizedImageDeclaredBytes(`  ${refOf(2, 1_048_576)}  `)).toBe(1_048_576);
    expect(
      parseExternalizedImageDeclaredBytes('[图片已外置: .yuna/local/tool-results/t/1.image.jpg(2048 字节)]'),
    ).toBe(2048);
  });

  it('缺失前缀/字节数/零值/非法格式返回 null', () => {
    expect(parseExternalizedImageDeclaredBytes('普通文本')).toBeNull();
    expect(
      parseExternalizedImageDeclaredBytes('[图片已外置: .yuna/local/tool-results/t/1.image.png]'),
    ).toBeNull();
    expect(parseExternalizedImageDeclaredBytes(refOf(1, 0))).toBeNull();
    expect(
      parseExternalizedImageDeclaredBytes('[图片已外置: .yuna/local/tool-results/t/1.image.png（abc 字节）]'),
    ).toBeNull();
    expect(
      parseExternalizedImageDeclaredBytes('[图片已外置: .yuna/local/tool-results/t/1.image.png（1.5 字节）]'),
    ).toBeNull();
    expect(parseExternalizedImageDeclaredBytes(null as unknown as string)).toBeNull();
  });
});

describe('estimateReplayImageReservation', () => {
  it('声明字节按 base64 向上取整换算并计入结构预留', () => {
    const reservation = estimateReplayImageReservation(refOf(1, 128));
    expect(reservation).not.toBeNull();
    expect(reservation!.base64Bytes).toBe(Math.ceil(128 / 3) * 4);
    expect(reservation!.reservedBytes).toBeGreaterThanOrEqual(reservation!.base64Bytes);
    // info 尾档边界：3 的整数倍不额外补齐
    expect(estimateReplayImageReservation(refOf(2, 3))!.base64Bytes).toBe(4);
    expect(estimateReplayImageReservation(refOf(3, 4))!.base64Bytes).toBe(8);
  });

  it('非法引用返回 null', () => {
    expect(estimateReplayImageReservation('not-a-ref')).toBeNull();
  });
});

describe('planReplayImageBudget', () => {
  it('预算充足时从最新向最旧在指定数量上限内全部入选并累计预留', () => {
    const refs = [refOf(1, 128), refOf(2, 256), refOf(3, 512)];
    const plan = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: textBaseline(),
      refs,
      maxExternalizedImages: 3,
    });
    expect(plan.selected.size).toBe(3);
    expect(plan.existingImageCount).toBe(0);
    expect(plan.countBudget).toBe(20);
    expect(plan.availableCount).toBe(20);
    expect(plan.selectedBytes).toBe(
      refs.reduce((sum, ref) => sum + estimateReplayImageReservation(ref)!.reservedBytes, 0),
    );
  });

  it('默认仅回放最新两张外置图片，更早引用保持文本占位不占用图片预算', () => {
    const refs = [refOf(1, 128), refOf(2, 256), refOf(3, 512), refOf(4, 1024)];
    const plan = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: textBaseline(),
      refs,
    });
    expect([...plan.selected].sort()).toEqual([2, 3]);
    expect(plan.selectedBytes).toBe(
      estimateReplayImageReservation(refs[2])!.reservedBytes +
        estimateReplayImageReservation(refs[3])!.reservedBytes,
    );
    const disabled = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: textBaseline(),
      refs,
      maxExternalizedImages: 0,
    });
    expect(disabled.selected.size).toBe(0);
  });

  it('条数预算不足时仅最新引用入选（既有内联图片占用条数）', () => {
    const refs = [refOf(1, 128), refOf(2, 256)];
    const plan = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: baselineWithUserImages(19, 40),
      refs,
    });
    expect(plan.existingImageCount).toBe(19);
    expect(plan.countBudget).toBe(20);
    expect(plan.availableCount).toBe(1);
    expect(plan.existingInlineBytes).toBe(19 * 40);
    expect([...plan.selected]).toEqual([1]);
  });

  it('单图声明原始字节超过内联预算时跳过该图但不阻断更旧的小图', () => {
    const oversizedRaw = 786_433;
    const refs = [refOf(1, 128), refOf(2, oversizedRaw)];
    const plan = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: textBaseline(),
      refs,
    });
    expect(plan.selected.has(1)).toBe(false);
    expect(plan.selected.has(0)).toBe(true);
    expect([...plan.selected]).toEqual([0]);
    // info 原始字节恰好等于预算仍入选（base64 膨胀只计请求体，不参与单图原始字节判定）
    const boundary = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: textBaseline(),
      refs: [refOf(3, 786_432)],
    });
    expect([...boundary.selected]).toEqual([0]);
  });

  it('命中端点单图原始字节上限时按协议轴拒绝（anthropic 5MB）', () => {
    const anthropic: ProviderImageBudgetIdentity = {
      vendorId: 'anthropic',
      apiProtocol: 'anthropic-messages',
      baseUrl: 'https://api.anthropic.com',
    };
    const exactRawBytes = 5_000_000;
    const overRawBytes = 5_000_001;
    const exact = planReplayImageBudget({
      identity: anthropic,
      baselineMessages: textBaseline(),
      refs: [refOf(1, exactRawBytes)],
    });
    expect([...exact.selected]).toEqual([0]);
    const over = planReplayImageBudget({
      identity: anthropic,
      baselineMessages: textBaseline(),
      refs: [refOf(1, overRawBytes)],
    });
    expect(over.selected.size).toBe(0);
  });

  it('请求体剩余字节不足时仅保留最新可容纳引用', () => {
    const factory: ProviderImageBudgetIdentity = {
      vendorId: 'factory-droid',
      baseUrl: 'https://api.factory.ai',
    };
    // info 文本基线约占 4MB，图片可用空间仅剩数十万字节
    const baseline = textBaseline('x'.repeat(4_000_000));
    const refs = [refOf(1, 400_000), refOf(2, 60_000)];
    const plan = planReplayImageBudget({
      identity: factory,
      baselineMessages: baseline,
      refs,
    });
    expect(plan.availableBytes).toBeGreaterThan(0);
    expect(plan.availableBytes).toBeLessThan(estimateReplayImageReservation(refs[0])!.reservedBytes);
    expect(plan.selected.has(1)).toBe(true);
    expect(plan.selected.has(0)).toBe(false);
  });

  it('既有内联图片字节占用扣减新增可用字节', () => {
    const baseline = baselineWithUserImages(1, 1000);
    const plan = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: baseline,
      refs: [refOf(1, 128)],
    });
    expect(plan.existingInlineBytes).toBeGreaterThanOrEqual(1000);
    expect(plan.availableBytes).toBe(
      Math.max(0, plan.imageRoomBytes - plan.existingInlineBytes),
    );
    expect(plan.selected.size).toBe(1);
  });

  it('忽略非法或缺失字节声明的引用', () => {
    const plan = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: textBaseline(),
      refs: ['[图片已外置: .yuna/local/tool-results/t/a.image.png]', refOf(2, 64)],
    });
    expect([...plan.selected]).toEqual([1]);
  });
});

describe('createReplayImageBudgetGuard', () => {
  it('仅放行预扫描选中且实际载荷满足预算的引用一次', () => {
    const ref = refOf(1, 128);
    const plan = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: textBaseline(),
      refs: [ref],
    });
    const guard = createReplayImageBudgetGuard(customIdentity, plan);
    const reservation = estimateReplayImageReservation(ref)!;
    const probe = { dataLength: reservation.base64Bytes, decodedBytes: 128 };
    expect(guard.tryAccept(0, ref, probe)).toBe(true);
    // info 同一出现下标不可重复消费预算
    expect(guard.tryAccept(0, ref, probe)).toBe(false);
    // info 未选中下标直接拒绝
    expect(guard.tryAccept(1, ref, probe)).toBe(false);
  });

  it('实际载荷为空/非法/增长超过声明大小时拒绝', () => {
    const ref = refOf(1, 128);
    const plan = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: textBaseline(),
      refs: [ref],
    });
    const guard = createReplayImageBudgetGuard(customIdentity, plan);
    const declaredBase64 = Math.ceil(128 / 3) * 4;
    expect(guard.tryAccept(0, ref, { dataLength: 0, decodedBytes: 0 })).toBe(false);
    expect(guard.tryAccept(0, ref, { dataLength: declaredBase64, decodedBytes: 0 })).toBe(false);
    expect(guard.tryAccept(0, ref, { dataLength: Number.NaN, decodedBytes: 128 })).toBe(false);
    // info 文件被改写增长：实际 base64 长度超过声明预留
    expect(guard.tryAccept(0, ref, { dataLength: declaredBase64 + 4, decodedBytes: 129 })).toBe(false);
    // info 拒绝后不消耗预算，仍可接受合法载荷
    expect(guard.tryAccept(0, ref, { dataLength: declaredBase64, decodedBytes: 128 })).toBe(true);
  });

  it('实际载荷超过内联单图原始预算或端点单图上限时拒绝', () => {
    const hugeRef = refOf(1, 8_000_000);
    const manualPlan: ReplayImageBudgetPlan = {
      selected: new Set([0]),
      existingImageCount: 0,
      countBudget: 20,
      imageRoomBytes: 20 * 1024 * 1024,
      existingInlineBytes: 0,
      availableBytes: 20 * 1024 * 1024,
      availableCount: 20,
      selectedBytes: 0,
    };
    const probeOf = (rawBytes: number) => ({
      dataLength: Math.ceil(rawBytes / 3) * 4,
      decodedBytes: rawBytes,
    });
    const customGuard = createReplayImageBudgetGuard(customIdentity, manualPlan);
    // info 原始字节恰好 786,432 放行，再超 1 字节拒绝
    expect(customGuard.tryAccept(0, hugeRef, probeOf(786_432))).toBe(true);
    const customReject = createReplayImageBudgetGuard(customIdentity, manualPlan);
    expect(customReject.tryAccept(0, hugeRef, probeOf(786_433))).toBe(false);
    const anthropic: ProviderImageBudgetIdentity = {
      vendorId: 'anthropic',
      apiProtocol: 'anthropic-messages',
      baseUrl: 'https://api.anthropic.com',
    };
    const anthropicGuard = createReplayImageBudgetGuard(anthropic, manualPlan);
    // info 未超声明且未超 anthropic 内联预算，原始字节恰好 5MB 放行、超 1 字节拒绝
    expect(anthropicGuard.tryAccept(0, hugeRef, probeOf(5_000_000))).toBe(true);
    const anthropicReject = createReplayImageBudgetGuard(anthropic, manualPlan);
    expect(anthropicReject.tryAccept(0, hugeRef, probeOf(5_000_001))).toBe(false);
  });

  it('剩余条数与字节不足时拒绝后续接受', () => {
    const refA = refOf(1, 128);
    const refB = refOf(2, 256);
    const planAB = planReplayImageBudget({
      identity: customIdentity,
      baselineMessages: baselineWithUserImages(19, 40),
      refs: [refA, refB],
    });
    // info 条数仅剩 1：b 入选、a 未入选；手动放开 a 验证剩余条数拒绝
    const countGuard = createReplayImageBudgetGuard(customIdentity, {
      ...planAB,
      selected: new Set([0, 1]),
    });
    const reservationA = estimateReplayImageReservation(refA)!;
    const reservationB = estimateReplayImageReservation(refB)!;
    expect(
      countGuard.tryAccept(0, refA, { dataLength: reservationA.base64Bytes, decodedBytes: 128 }),
    ).toBe(true);
    expect(
      countGuard.tryAccept(1, refB, { dataLength: reservationB.base64Bytes, decodedBytes: 256 }),
    ).toBe(false);

    const bytesGuard = createReplayImageBudgetGuard(customIdentity, {
      ...planAB,
      availableCount: 5,
      availableBytes: reservationA.reservedBytes,
      selected: new Set([0, 1]),
    });
    expect(
      bytesGuard.tryAccept(0, refA, { dataLength: reservationA.base64Bytes, decodedBytes: 128 }),
    ).toBe(true);
    expect(
      bytesGuard.tryAccept(1, refB, { dataLength: reservationB.base64Bytes, decodedBytes: 256 }),
    ).toBe(false);
  });
});
