import { createSttEndpointDetector } from '../sttRuntimeCore';

describe('sttRuntimeCore 自适应端点', () => {
  it('低音量语音在自适应模式下可被识别', () => {
    const detector = createSttEndpointDetector({
      frameMs: 20,
      silenceMs: 60,
      minSpeechMs: 40,
      speechThreshold: 0.03,
      silenceThreshold: 0.015,
      adaptiveThreshold: true,
    });
    const events = [];
    for (let i = 0; i < 10; i += 1) events.push(...detector.push(0.002));
    for (let i = 0; i < 4; i += 1) events.push(...detector.push(0.01));
    expect(events.some((event) => event.type === 'speech-start')).toBe(true);
    for (let i = 0; i < 4; i += 1) events.push(...detector.push(0.001));
    expect(events.some((event) => event.type === 'speech-end')).toBe(true);
  });

  it('关闭自适应时维持固定阈值行为', () => {
    const detector = createSttEndpointDetector({
      frameMs: 20,
      speechThreshold: 0.03,
      silenceThreshold: 0.015,
    });
    const events = [];
    for (let i = 0; i < 4; i += 1) events.push(...detector.push(0.01));
    expect(events).toHaveLength(0);
  });
});
