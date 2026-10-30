/**
 * advisorEvictionCore 测试：预算内不驱逐、大工具块驱逐且预算内、标记可追溯、
 * 非工具块/小块不驱逐、按块从大到小驱逐、头尾保留。
 */
import { evictAdvisorToolResults } from '../advisorEvictionCore';

/** 构造指定字节大小的工具结果块（ASCII 填充） */
function toolBlock(tag: string, bytes: number): string {
  // 前缀 `tool: ${tag}\n` 的字节数（ASCII 与字节数一致）
  const prefix = `tool: ${tag}\n`;
  // 尾部标记（驱逐后仍应保留）
  return `${prefix}${'x'.repeat(Math.max(0, bytes - prefix.length - 8))}TAILMARK`;
}

/** 构造指定字节大小的非工具块 */
function plainBlock(role: string, bytes: number): string {
  // 前缀 `${role}: \n` 的字节数
  const prefix = `${role}: \n`;
  return prefix + 'y'.repeat(Math.max(0, bytes - prefix.length));
}

describe('evictAdvisorToolResults', () => {
  it('预算内不驱逐', () => {
    const transcript = 'user: 任务\n\nassistant: 完成';
    const result = evictAdvisorToolResults(transcript, 2048);
    expect(result.evicted).toHaveLength(0);
    expect(result.transcript).toBe(transcript);
  });

  it('超预算驱逐大工具块且结果在预算内', () => {
    const bigTool = toolBlock('big', 5000);
    const transcript = `user: 任务\n\nassistant: 说明\n\n${bigTool}`;
    const result = evictAdvisorToolResults(transcript, 2048);
    expect(result.evicted).toHaveLength(1);
    expect(result.evicted[0]?.originalBytes).toBe(Buffer.byteLength(bigTool, 'utf8'));
    expect(Buffer.byteLength(result.transcript, 'utf8')).toBeLessThanOrEqual(2048);
  });

  it('驱逐标记可追溯（标记注入 + 记录字节）', () => {
    const bigTool = toolBlock('trace', 5000);
    const transcript = `user: 任务\n\n${bigTool}`;
    const result = evictAdvisorToolResults(transcript, 2048);
    expect(result.transcript).toContain('工具结果已驱逐');
    expect(result.evicted[0]?.marker).toContain('工具结果已驱逐');
    expect(result.transcript).toContain(result.evicted[0]?.marker ?? '');
  });

  it('驱逐后保留块头尾', () => {
    const bigTool = toolBlock('keep', 5000);
    const transcript = `user: 任务\n\n${bigTool}`;
    const result = evictAdvisorToolResults(transcript, 2048);
    expect(result.transcript).toContain('tool: keep');
    expect(result.transcript).toContain('TAILMARK');
  });

  it('非工具大块不驱逐', () => {
    const bigAssistant = plainBlock('assistant', 5000);
    const transcript = `user: 任务\n\n${bigAssistant}`;
    const result = evictAdvisorToolResults(transcript, 2048);
    expect(result.evicted).toHaveLength(0);
    expect(result.transcript).toBe(transcript);
  });

  it('未达门槛的小工具块不驱逐', () => {
    const smallTool = toolBlock('small', 500);
    const transcript = `user: 任务\n\n${smallTool}`;
    const result = evictAdvisorToolResults(transcript, 2048);
    expect(result.evicted).toHaveLength(0);
    expect(result.transcript).toBe(transcript);
  });

  it('多块按从大到小驱逐直至预算内', () => {
    const bigger = toolBlock('bigger', 6000);
    const smaller = toolBlock('smaller', 3000);
    const transcript = `user: 任务\n\n${bigger}\n\n${smaller}`;
    const result = evictAdvisorToolResults(transcript, 2500);
    expect(result.evicted).toHaveLength(2);
    expect(result.evicted[0]?.originalBytes ?? 0).toBeGreaterThan(result.evicted[1]?.originalBytes ?? 0);
    expect(Buffer.byteLength(result.transcript, 'utf8')).toBeLessThanOrEqual(2500);
  });

  it('空 transcript 安全返回', () => {
    const result = evictAdvisorToolResults('', 2048);
    expect(result.evicted).toHaveLength(0);
    expect(result.transcript).toBe('');
  });
});
