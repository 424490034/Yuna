/**
 * Hugging Face GGUF 模型发现窗口：搜索并展示仓库结果。
 */
import { useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { Input, Modal, Spin } from 'antd';
import styled from 'styled-components';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmDiscoverModel,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../yuna/utils/yunaPopupContainer';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 结果列表容器
const ResultList = styled.ul`
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 单个仓库条目
const ResultItem = styled.li`
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.background};
`;

// 仓库 ID
const RepoId = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: 600;
  overflow-wrap: anywhere;
`;

// 仓库元信息
const RepoMeta = styled.div`
  margin-top: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 空结果或失败提示
const Notice = styled.div`
  padding: 24px 12px;
  text-align: center;
  color: ${theme.textMuted};
`;

// 数量格式化
function formatCount(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value);
}

// 发现窗口属性
interface DiscoverDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
}

// Hugging Face 模型发现窗口
export function DiscoverDialog(props: DiscoverDialogProps): ReactElement {
  // 搜索关键词
  const [query, setQuery] = useState('');
  // 搜索结果
  const [models, setModels] = useState<LocalLlmDiscoverModel[] | null>(null);
  // 搜索中
  const [loading, setLoading] = useState(false);
  // 搜索失败
  const [failed, setFailed] = useState(false);

  // 触发搜索；搜索中忽略重复触发
  const handleSearch = useCallback(
    async (value: string) => {
      const keyword = value.trim();
      if (!keyword || loading) {
        return;
      }
      setLoading(true);
      setFailed(false);
      try {
        setModels(await localLlmApi.discoverModels(keyword, 20));
      } catch {
        setFailed(true);
        setModels(null);
      } finally {
        setLoading(false);
      }
    },
    [loading],
  );

  return (
    <Modal
      open={props.open}
      title="发现 GGUF 模型"
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Input.Search
        value={query}
        placeholder="搜索 Hugging Face GGUF 仓库，例如 qwen2.5"
        allowClear
        enterButton="搜索"
        loading={loading}
        disabled={loading}
        onChange={(event) => setQuery(event.target.value)}
        onSearch={(value) => {
          void handleSearch(value);
        }}
      />
      {loading ? (
        <Notice>
          <Spin size="small" /> 正在搜索…
        </Notice>
      ) : failed ? (
        <Notice>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</Notice>
      ) : models === null ? (
        <Notice>输入关键词后搜索 Hugging Face 上的 GGUF 仓库。</Notice>
      ) : models.length === 0 ? (
        <Notice>没有找到匹配的 GGUF 仓库。</Notice>
      ) : (
        <ResultList aria-label="Hugging Face GGUF 搜索结果">
          {models.map((model) => (
            <ResultItem key={model.id}>
              <RepoId>{model.id}</RepoId>
              <RepoMeta>
                下载 {formatCount(model.downloads)} · 点赞 {formatCount(model.likes)} ·{' '}
                {model.gated ? '需要授权' : '公开'} · {model.ggufFiles.length} 个 GGUF 文件
              </RepoMeta>
              {model.ggufFiles.length > 0 ? (
                <RepoMeta>{model.ggufFiles.slice(0, 4).join('、')}</RepoMeta>
              ) : null}
            </ResultItem>
          ))}
        </ResultList>
      )}
    </Modal>
  );
}
