// info 处理器作业测试组件
// info 允许用户选择文件测试处理器，显示实时进度，支持取消
// info  ProcessorJobTest.tsx

import React, { useState, useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { Button, Input, Progress, message, Typography } from 'antd';
import {
  PlayCircleOutlined,
  StopOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useFileProcessorStartJob, useFileProcessorCancelJob, useFileProcessorGetJobStatus } from '../../../../../apis/aiRuntime/fileProcessor';

const { Text } = Typography;

const TestSection = styled.div`
  margin-top: 24px;
  padding: 16px;
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 8px;
  background: ${Color.BackgroundSecondary};
`;

const TestTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  margin-bottom: 12px;
`;

const InputRow = styled.div`
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
`;

const FilePathInput = styled(Input)`
  flex: 1;
`;

const ProgressSection = styled.div`
  margin-top: 12px;
`;

const StatusRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
`;

const StatusText = styled(Text)<{ $status: string }>`
  color: ${(props) =>
    props.$status === 'completed'
      ? Color.Success
      : props.$status === 'failed'
        ? Color.Error
        : props.$status === 'cancelled'
          ? Color.TextSecondary
          : Color.Primary};
`;

const ResultBox = styled.div`
  margin-top: 12px;
  padding: 8px 12px;
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 6px;
  background: ${Color.BackgroundPrimary || Color.BackgroundSecondary};
  max-height: 120px;
  overflow-y: auto;
  font-size: ${FontSize.Small};
  color: ${Color.TextColor};
  white-space: pre-wrap;
  word-break: break-all;
`;

type JobStatus = 'idle' | 'running' | 'completed' | 'failed' | 'cancelled';

interface ProcessorJobTestProps {
  processorId: string;
  feature: 'image_to_text' | 'document_to_markdown';
  available: boolean;
}

export const ProcessorJobTest: React.FC<ProcessorJobTestProps> = ({
  processorId,
  feature,
  available,
}) => {
  const [filePath, setFilePath] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const jobIdRef = useRef<string | null>(null);

  // 使用手动触发的 hooks
  const [, runStartJob] = useFileProcessorStartJob();
  const [, runCancelJob] = useFileProcessorCancelJob();
  const [, runGetJobStatus] = useFileProcessorGetJobStatus();

  // 清理轮询
  const clearPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  // 开始轮询作业状态
  const startPolling = useCallback(
    (id: string) => {
      clearPolling();
      pollingRef.current = setInterval(async () => {
        try {
          const response = await runGetJobStatus({
            data: { jobId: id },
          });
          const job = response?.data?.job;
          if (!job) return;

          setProgress(job.progress ?? 0);
          setJobStatus(job.status as JobStatus);

          if (job.status === 'completed') {
            clearPolling();
            setResult(job.result ?? '处理完成');
          } else if (job.status === 'failed') {
            clearPolling();
            setError(job.error ?? '处理失败');
            message.error(`处理失败: ${job.error ?? '未知错误'}`);
          } else if (job.status === 'cancelled') {
            clearPolling();
            message.info('作业已取消');
          }
        } catch {
          // 轮询失败不中断，继续尝试
        }
      }, 1000);
    },
    [clearPolling, runGetJobStatus],
  );

  // 组件卸载时清理
  useEffect(() => {
    return () => clearPolling();
  }, [clearPolling]);

  /** 开始测试 */
  const handleStart = useCallback(async () => {
    if (!filePath.trim()) {
      message.warning('请输入文件路径');
      return;
    }

    setJobStatus('running');
    setProgress(0);
    setResult('');
    setError('');

    try {
      const response = await runStartJob({
        data: {
          feature,
          processorId,
          filePath: filePath.trim(),
        },
      });
      const id = response?.data?.jobId;
      if (id) {
        setJobId(id);
        jobIdRef.current = id;
        startPolling(id);
        message.success('作业已启动');
      }
    } catch (err) {
      setJobStatus('failed');
      setError(err instanceof Error ? err.message : '启动失败');
      message.error('启动作业失败');
    }
  }, [filePath, feature, processorId, runStartJob, startPolling]);

  /** 取消作业 */
  const handleCancel = useCallback(async () => {
    const id = jobIdRef.current;
    if (!id) return;
    try {
      await runCancelJob({ data: { jobId: id } });
      setJobStatus('cancelled');
      clearPolling();
      message.info('作业已取消');
    } catch {
      message.error('取消作业失败');
    }
  }, [runCancelJob, clearPolling]);

  if (!available) return null;

  return (
    <TestSection>
      <TestTitle>
        <PlayCircleOutlined /> 处理器测试
      </TestTitle>

      <InputRow>
        <FilePathInput
          placeholder="输入文件路径（如 C:\\test.png）"
          value={filePath}
          onChange={(e) => setFilePath(e.target.value)}
          prefix={<FileTextOutlined />}
          disabled={jobStatus === 'running'}
          onPressEnter={handleStart}
        />
        <Button
          type="primary"
          icon={<PlayCircleOutlined />}
          onClick={handleStart}
          loading={jobStatus === 'running'}
          disabled={jobStatus === 'running' || !available}
        >
          测试
        </Button>
        {jobStatus === 'running' && (
          <Button
            danger
            icon={<StopOutlined />}
            onClick={handleCancel}
          >
            取消
          </Button>
        )}
      </InputRow>

      {jobStatus !== 'idle' && (
        <ProgressSection>
          <Progress
            percent={progress}
            status={
              jobStatus === 'failed'
                ? 'exception'
                : jobStatus === 'cancelled'
                  ? 'normal'
                  : jobStatus === 'completed'
                    ? 'success'
                    : 'active'
            }
          />

          <StatusRow>
            <StatusText $status={jobStatus}>
              状态：{STATUS_LABEL[jobStatus] ?? jobStatus}
            </StatusText>
            {jobId && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                ID: {jobId}
              </Text>
            )}
          </StatusRow>

          {result && (
            <ResultBox>
              <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                处理结果：
              </Text>
              {result.length > 500 ? `${result.slice(0, 500)}...` : result}
            </ResultBox>
          )}

          {error && (
            <ResultBox>
              <Text type="danger" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                错误信息：
              </Text>
              {error}
            </ResultBox>
          )}
        </ProgressSection>
      )}
    </TestSection>
  );
};

const STATUS_LABEL: Record<string, string> = {
  idle: '待测试',
  running: '运行中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
};