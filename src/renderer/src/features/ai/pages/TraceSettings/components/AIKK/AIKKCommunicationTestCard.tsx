import { useCallback, useMemo, useState } from 'react';
import { SendOutlined } from '@ant-design/icons';
import { Badge } from '../../../../../openclaw/components/ui/badge';
import { Button } from '../../../../../openclaw/components/ui/button';
import { Textarea } from '../../../../../openclaw/components/ui/textarea';
import { useMessage } from '../../../../../../hooks/useMessage';
import { useAIKKCommunicationTest } from '../../../../../../apis/ai/aiKK';
import type { AIKKCommunicationTestResult } from '../../../../../../apis/ai/aiKK';

/** 默认测试消息 */
const DEFAULT_TEST_MESSAGE = '你好 KK，请回复一条通信测试消息';

/** 通信测试结果徽章 */
const getResultVariant = (result: AIKKCommunicationTestResult | null) => {
  if (!result) {
    return 'secondary';
  }
  return result.reply ? 'success' : 'warning';
};

/** OpenClaw 通信测试卡片 */
export function AIKKCommunicationTestCard() {
  /** 消息提示 */
  const { success, error } = useMessage();

  /** 测试消息 */
  const [message, setMessage] = useState(DEFAULT_TEST_MESSAGE);

  /** 测试结果 */
  const [result, setResult] = useState<AIKKCommunicationTestResult | null>(null);

  /** 通信测试请求 */
  const [{ loading }, testCommunication] = useAIKKCommunicationTest();

  /** 是否可以测试 */
  const canTest = useMemo(() => message.trim().length > 0 && !loading, [loading, message]);

  /** 执行通信测试 */
  const handleTest = useCallback(async () => {
    const nextMessage = message.trim();
    if (!nextMessage) {
      error('请输入测试消息');
      return;
    }

    const response = await testCommunication({ data: { message: nextMessage } });
    const responseData = response?.data;
    if (responseData?.success) {
      setResult(responseData.data);
      success('通信测试完成');
      return;
    }

    setResult(responseData?.data ?? null);
    error(responseData?.error ?? '通信测试失败');
  }, [error, message, success, testCommunication]);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
          OpenClaw 通信测试
        </h3>
        <p className="text-[13px] text-muted-foreground mt-1">
          发送真实消息验证 Gateway、Agent、队列与 KK 回复链路
        </p>
      </div>

      <div className="rounded-xl border border-border p-5 bg-muted/30 space-y-4">
        <Textarea
          value={message}
          onChange={(event): void => setMessage(event.target.value)}
          placeholder="请输入要发送给 KK 的测试消息"
          className="rounded-xl bg-background/70 border-border text-[14px]"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Badge variant={getResultVariant(result)}>
              {result?.reply ? '已返回回复' : '等待测试'}
            </Badge>
            <Badge variant={result?.gateway.connected ? 'success' : 'secondary'}>
              Gateway {result?.gateway.connected ? '已连接' : '未验证'}
            </Badge>
            <Badge variant={result?.agent.agentAvailable ? 'success' : 'secondary'}>
              Agent {result?.agent.agentAvailable ? '可用' : '未验证'}
            </Badge>
          </div>

          <Button
            variant="default"
            onClick={(): void => void handleTest()}
            disabled={!canTest}
            className="rounded-xl h-9 px-4"
          >
            <SendOutlined style={{ fontSize: 14, marginRight: 6 }} />
            {loading ? '测试中' : '发送测试'}
          </Button>
        </div>

        {result && (
          <div className="rounded-lg border border-border/70 bg-background/60 p-3 space-y-2">
            <div className="text-[13px] text-muted-foreground">
              耗时：{result.elapsedMs ?? '-'} ms · 请求：{result.requestId ?? '-'}
            </div>
            <div className="text-[14px] text-foreground whitespace-pre-wrap leading-relaxed">
              {result.reply || result.queue.lastError || result.gateway.error || result.agent.error || '未返回回复'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default AIKKCommunicationTestCard;
