/** lapsCore 单测：阶段累加、总耗时与空停结构化日志。 */
import { Laps, formatEmptyStopLog } from '../lapsCore';

describe('Laps', () => {
  it('每个阶段计入距离上次分段的耗时，同阶段累加', () => {
    let now = 1_000;
    const laps = new Laps(() => now);
    now = 1_050;
    laps.lap('steeringMs');
    now = 1_120;
    laps.lap('prepareProviderMs');
    now = 1_200;
    laps.lap('steeringMs');
    const record = laps.record();
    expect(record.steeringMs).toBe(130);
    expect(record.prepareProviderMs).toBe(70);
    expect(record.totalMs).toBe(200);
  });

  it('空停日志携带请求/模型/停止原因与阶段耗时', () => {
    const line = formatEmptyStopLog({
      threadId: 't1',
      requestId: 'req_t1_0_1',
      modelId: 'm1',
      provider: 'p1',
      stopReason: 'stop',
      stopType: 'end_turn',
      deliveryLaps: { steeringMs: 5, totalMs: 42 },
    });
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.event).toBe('turn.empty-stop');
    expect(parsed.threadId).toBe('t1');
    expect(parsed.requestId).toBe('req_t1_0_1');
    expect(parsed.modelId).toBe('m1');
    expect(parsed.provider).toBe('p1');
    expect(parsed.deliveryLaps).toEqual({ steeringMs: 5, totalMs: 42 });
  });
});
