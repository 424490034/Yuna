/**
 * VadConfirmGate 确认门测试（vad-interrupt-noise-hardening）
 *
 * @jest-environment node
 *
 * 两段式打断：滑窗预判（arm）后需持续语音确认（确认窗内 hot 时长 ≥400ms、冷隙 >300ms 撤销进度）
 * - 短促噪声（能量爆发 <400ms）→ 撤销进度，不触发
 * - 持续真实语音（hot 持续 ≥400ms，允许 ≤300ms 换气冷隙）→ 触发一次并脱离确认态
 */
import { VadConfirmGate, VAD_CONFIRM_HOLD_MS, VAD_CONFIRM_GAP_MS } from '../discussionSessionVad';

/** 构造已进入确认态的门（滑窗预判达标语义） */
function makeArmedGate(): VadConfirmGate {
  const gate = new VadConfirmGate();
  gate.arm();
  return gate;
}

describe('VadConfirmGate', () => {
  it('常量契约：确认时长 400ms / 冷隙容忍 300ms', () => {
    expect(VAD_CONFIRM_HOLD_MS).toBe(400);
    expect(VAD_CONFIRM_GAP_MS).toBe(300);
  });

  it('非确认态喂帧：恒 false 不记账（复位后需重新 arm）', () => {
    const gate = new VadConfirmGate();
    expect(gate.feed(true, 0)).toBe(false);
    expect(gate.feed(true, 100)).toBe(false);
    expect(gate.isArmed()).toBe(false);
  });

  it('短促噪声撤销：hot 200ms 后静音超冷隙 → 进度清零，之后重新累计需再达 400ms', () => {
    const gate = makeArmedGate();
    // info hot 帧 0/100/200（累计 200ms < 400ms）
    expect(gate.feed(true, 0)).toBe(false);
    expect(gate.feed(true, 100)).toBe(false);
    expect(gate.feed(true, 200)).toBe(false);
    // info 冷隙：550ms 帧距上一帧 350ms > 300ms → 进度清零
    expect(gate.feed(false, 550)).toBe(false);
    expect(gate.isArmed()).toBe(true);
    // info 新语音重新累计：300ms 不足以触发
    gate.feed(true, 700);
    gate.feed(true, 800);
    gate.feed(true, 900);
    expect(gate.feed(true, 1000)).toBe(false);
    // info 满 400ms 才触发
    expect(gate.feed(true, 1100)).toBe(true);
  });

  it('持续真实语音确认：hot 持续 ≥400ms → 触发一次并脱离确认态', () => {
    const gate = makeArmedGate();
    // info 连续 hot 帧 0..400（帧距 100ms，累计 400ms 达标）
    expect(gate.feed(true, 0)).toBe(false);
    expect(gate.feed(true, 100)).toBe(false);
    expect(gate.feed(true, 200)).toBe(false);
    expect(gate.feed(true, 300)).toBe(false);
    expect(gate.feed(true, 400)).toBe(true);
    // info 触发后自动脱离确认态：继续喂帧恒 false
    expect(gate.feed(true, 500)).toBe(false);
    expect(gate.isArmed()).toBe(false);
  });

  it('换气冷隙容忍：确认窗内 ≤300ms 冷隙不清进度，前后 hot 累计达标触发', () => {
    const gate = makeArmedGate();
    // info hot 200ms → 换气（冷帧间隔 150/100ms 均在容忍内）→ hot 继续
    gate.feed(true, 0);
    gate.feed(true, 100);
    gate.feed(true, 200);
    gate.feed(false, 350);
    gate.feed(false, 450);
    // info 换气不清进度：350 帧尾段计入后累计 350 < 400 → 不触发
    expect(gate.feed(true, 550)).toBe(false);
    // info 累计达 400ms（350 + 100）→ 650 帧触发
    expect(gate.feed(true, 650)).toBe(true);
  });

  it('冷隙边界：间隔 >300ms 清进度重新累计；间隔略小于阈值保留进度', () => {
    // info 对照组 A：间隔 350ms（>300）→ 清进度，新语音重新累计 400ms 后触发
    const gateA = makeArmedGate();
    gateA.feed(true, 0);
    gateA.feed(true, 100);
    gateA.feed(true, 200);
    gateA.feed(false, 550);
    gateA.feed(true, 650);
    gateA.feed(true, 750);
    // info 清进度后重新累计：650→950 仅 300ms → 不触发
    expect(gateA.feed(true, 850)).toBe(false);
    expect(gateA.feed(true, 950)).toBe(false);
    // info 累计到 400ms（1050 帧）→ 触发
    expect(gateA.feed(true, 1050)).toBe(true);

    // info 对照组 B：间隔 250ms（<300，换气内）→ 保留进度，换气间隙按语音尾段计入累计
    const gateB = makeArmedGate();
    gateB.feed(true, 0);
    gateB.feed(true, 100);
    gateB.feed(true, 200);
    // info 累计 200ms + 换气尾段 250ms = 450ms ≥ 400 → 换气冷帧即触发（进度未清零的证据）
    expect(gateB.feed(false, 450)).toBe(true);
    // info 触发后已脱离确认态：后续喂帧恒 false
    expect(gateB.feed(true, 550)).toBe(false);
    expect(gateB.isArmed()).toBe(false);
  });

  it('显式 reset：清空确认态（会话关闭/滑窗重置联动）', () => {
    const gate = makeArmedGate();
    gate.feed(true, 0);
    gate.feed(true, 100);
    gate.reset();
    expect(gate.isArmed()).toBe(false);
    // info reset 后需重新 arm 才会确认
    gate.arm();
    gate.feed(true, 1000);
    gate.feed(true, 1100);
    gate.feed(true, 1200);
    expect(gate.feed(true, 1400)).toBe(true);
  });
});
