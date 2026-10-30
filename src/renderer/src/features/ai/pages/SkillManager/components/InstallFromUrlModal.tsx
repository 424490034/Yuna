// info 从 URL 安装 Skill 弹窗组件
// info 用户输入 GitHub URL 进行安装(走 claude-plugins 源,git clone)
import React, { useState, useCallback, useMemo } from 'react';
import { Input, Button, Alert, message } from 'antd';
import { LinkOutlined, GithubOutlined } from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useSkillManagerInstall } from '../../../../../apis/aiRuntime/skillManager';

// info 内容容器
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 可滚动内容区域（最大高度400px，超出滚动）
const ScrollableBody = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 说明文本
const Description = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
  line-height: 1.5;
`;

// info URL 输入区
const InputWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 输入标签
const InputLabel = styled.label`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 输入提示
const InputHint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
`;

// info 解析结果预览
const ParsedPreview = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 8px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColorTwo};
  font-size: ${FontSize.Small};
`;

// info 底部操作
const FooterActions = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 12px;
`;

// info InstallFromUrlModal 组件 Props
interface InstallFromUrlModalProps {
  // info 弹窗是否打开
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 安装成功后刷新列表
  onInstalled?: () => void;
}

// info 解析 GitHub URL 为 owner/repo
function parseGithubUrl(
  url: string,
): { owner: string; repo: string; ref?: string } | null {
  // info 支持格式: github.com/{owner}/{repo} 或 github.com/{owner}/{repo}/tree/{ref}
  const match = url.match(
    /github\.com\/([^/]+)\/([^/]+?)(?:\/tree\/([^/]+))?(?:\/)?$/,
  );
  if (!match) return null;
  const [, owner, repo, ref] = match;
  // info 清理可能的 .git 后缀
  const cleanRepo = repo.replace(/\.git$/, '');
  return { owner, repo: cleanRepo, ref: ref || 'main' };
}

// info 从 URL 安装弹窗组件
export const InstallFromUrlModal: React.FC<InstallFromUrlModalProps> = ({
  open,
  onClose,
  onInstalled,
}) => {
  // info URL 输入
  const [url, setUrl] = useState('');
  // info 安装中状态
  const [installing, setInstalling] = useState(false);
  // info 错误信息
  const [error, setError] = useState<string | null>(null);
  // info 安装 IPC
  const [, installSkill] = useSkillManagerInstall();

  // info 解析 URL
  const parsed = useMemo(() => {
    if (!url.trim()) return null;
    return parseGithubUrl(url.trim());
  }, [url]);

  // info 判断 URL 格式是否有效
  const isValidUrl = useMemo(() => {
    if (!url.trim()) return false;
    return url.includes('github.com/') && url.split('/').length >= 5;
  }, [url]);

  // info 关闭弹窗（重置状态）
  const handleClose = useCallback(() => {
    setUrl('');
    setError(null);
    setInstalling(false);
    onClose();
  }, [onClose]);

  // info 确认安装(走 claude-plugins 源,git clone owner/repo)
  const handleInstall = useCallback(async () => {
    if (!parsed) {
      setError('无法解析 GitHub URL，请检查格式');
      return;
    }

    setInstalling(true);
    setError(null);

    try {
      // info claude-plugins 源:identifier = owner/repo,后端 git clone
      const identifier = `${parsed.owner}/${parsed.repo}`;
      const result = await installSkill({
        data: { source: 'claude-plugins', identifier },
      });
      // info handler 返回 { data: { success, error?, skill? } },axios body 在 result.data
      const resp = (result.data as { data?: { success?: boolean; error?: string } })?.data || {};
      if (!resp.success) {
        throw new Error(resp.error || '安装失败');
      }
      message.success(`${parsed.owner}/${parsed.repo} 安装成功`);
      onInstalled?.();
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '安装失败，请检查网络连接或仓库是否存在');
    } finally {
      setInstalling(false);
    }
  }, [parsed, installSkill, onInstalled, handleClose]);

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title="从 URL 安装"
      open={open}
      onCancel={handleClose}
      footer={false}
      width={480}
    >
      <ContentWrapper>
        <ScrollableBody>
          <Description>
            输入 GitHub 仓库地址，系统将自动下载并安装对应
            Skill。支持格式：
            <br />
            <code>https://github.com/owner/repo</code>
          </Description>

          {/* 错误提示 */}
          {error && (
            <Alert
              title={error}
              type="error"
              showIcon
              closable
              onClose={() => setError(null)}
            />
          )}

          {/* URL 输入 */}
          <InputWrapper>
            <InputLabel>GitHub URL</InputLabel>
            <Input
              prefix={<GithubOutlined style={{ color: Color.TextSecondary }} />}
              placeholder="https://github.com/anthropic/code-review"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              onPressEnter={handleInstall}
              disabled={installing}
            />
            <InputHint>
              {isValidUrl && !parsed
                ? '⚠️ URL 格式不正确，请确保为 github.com/{owner}/{repo} 格式'
                : parsed
                  ? `✓ 将安装 ${parsed.owner}/${parsed.repo}（分支: ${parsed.ref}）`
                  : '输入完整的 GitHub 仓库地址'}
            </InputHint>
          </InputWrapper>

          {/* 解析预览 */}
          {parsed && (
            <ParsedPreview>
              <LinkOutlined style={{ color: Color.Primary }} />
              <span>
                <strong>{parsed.owner}</strong> / <strong>{parsed.repo}</strong>
              </span>
              <span style={{ color: Color.TextDesc }}>
                分支: {parsed.ref}
              </span>
            </ParsedPreview>
          )}
        </ScrollableBody>

        {/* 底部操作 */}
        <FooterActions>
          <Button onClick={handleClose} disabled={installing}>
            取消
          </Button>
          <Button
            type="primary"
            onClick={handleInstall}
            loading={installing}
            disabled={!parsed}
          >
            {installing ? '安装中...' : '确认安装'}
          </Button>
        </FooterActions>
      </ContentWrapper>
    </Modal>
  );
};
