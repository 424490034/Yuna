// info 系统技能发现弹窗组件
// info 扫描外部 CLI 工具技能目录，展示可导入的系统技能
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Input, Button, Empty, Spin, Tag, message } from 'antd';
import { SearchOutlined, ImportOutlined, CheckOutlined, ExclamationCircleOutlined, FolderOpenOutlined } from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useSkillManagerDiscoverSystem,
  useSkillManagerImportSystem,
} from '../../../../../apis/aiRuntime/skillManager';
import type { SystemSkillCandidate } from '../../../../../apis/aiRuntime/skillManager';

// info 弹窗 Props
interface SystemSkillDialogProps {
  // info 弹窗是否打开
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 导入成功后刷新列表
  onImported?: () => void;
}

// info 内容容器
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
`;

// info 搜索框区域
const SearchArea = styled.div`
  display: flex;
  gap: 12px;
  align-items: center;
`;

// info 统计信息
const StatsRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info 技能列表容器
const SkillList = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 360px;
  overflow-y: auto;
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 8px;
`;

// info 单个技能行
const SkillItem = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid ${Color.BorderColorTwo};

  &:last-child {
    border-bottom: none;
  }
`;

// info 技能图标区
const SkillIcon = styled.div<{ $status: string }>`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  flex-shrink: 0;
  font-size: ${FontSize.Large};
  background: ${(props) =>
    props.$status === 'conflict'
      ? Color.BackgroundRed
      : props.$status === 'registered'
        ? Color.PrimaryLight
        : Color.Background};
  color: ${(props) =>
    props.$status === 'conflict'
      ? Color.TextRed
      : props.$status === 'registered'
        ? Color.Primary
        : Color.TextSecondary};
`;

// info 技能信息区
const SkillInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
`;

// info 技能名称行
const SkillNameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 技能名称
const SkillName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 技能来源标签
const SourceTag = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  flex-shrink: 0;
`;

// info 技能描述
const SkillDesc = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 技能目录路径
const SkillPath = styled.span`
  font-size: ${FontSize.XXSmall};
  color: ${Color.TextDesc};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: monospace;
`;

// info 空状态容器
const EmptyWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48px 0;
`;

// info 加载状态容器
const LoadingWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48px 0;
`;

// info 系统技能发现弹窗组件
export const SystemSkillDialog: React.FC<SystemSkillDialogProps> = ({
  open,
  onClose,
  onImported,
}) => {
  // info 搜索关键词
  const [searchKeyword, setSearchKeyword] = useState('');

  // info 导入中的技能 ID 集合
  const [importingIds, setImportingIds] = useState<Set<string>>(new Set());

  // info 发现系统技能 API
  const [discoverResult, discoverFetch] = useSkillManagerDiscoverSystem();

  // info 导入系统技能 API
  const [, importFetch] = useSkillManagerImportSystem();

  // info 弹窗打开时触发发现
  useEffect(() => {
    if (open) {
      setSearchKeyword('');
      setImportingIds(new Set());
      discoverFetch();
    }
  }, [open, discoverFetch]);

  // info 提取技能列表
  const candidates = useMemo(() => {
    return (discoverResult?.data as { candidates?: SystemSkillCandidate[] })?.candidates ?? [];
  }, [discoverResult]);

  // info 加载状态
  const loading = !discoverResult || (discoverResult.loading ?? false);

  // info 错误信息
  const error = discoverResult?.error
    ? (discoverResult.error as { message?: string })?.message || String(discoverResult.error)
    : null;

  // info 搜索过滤
  const filteredCandidates = useMemo(() => {
    const normalized = searchKeyword.trim().toLowerCase();
    if (!normalized) return candidates;
    return candidates.filter(
      (skill) =>
        skill.name.toLowerCase().includes(normalized) ||
        skill.description.toLowerCase().includes(normalized) ||
        skill.filename.toLowerCase().includes(normalized),
    );
  }, [candidates, searchKeyword]);

  // info 统计
  const stats = useMemo(() => {
    const available = candidates.filter((s) => s.status === 'available').length;
    const registered = candidates.filter((s) => s.status === 'registered').length;
    const conflict = candidates.filter((s) => s.status === 'conflict').length;
    return { available, registered, conflict, total: candidates.length };
  }, [candidates]);

  // info 关闭弹窗（重置状态）
  const handleClose = useCallback(() => {
    setSearchKeyword('');
    setImportingIds(new Set());
    onClose();
  }, [onClose]);

  // info 导入技能
  const handleImport = useCallback(
    async (skill: SystemSkillCandidate) => {
      setImportingIds((prev) => new Set(prev).add(skill.id));
      try {
        const result = await importFetch({ data: { directoryPath: skill.directoryPath } });
        const resp = (result.data as { data?: { success?: boolean; error?: string } })?.data || {};
        if (!resp.success) {
          throw new Error(resp.error || '导入失败');
        }
        message.success(`${skill.name} 导入成功`);
        onImported?.();
        // info 刷新发现列表
        discoverFetch();
      } catch (err) {
        message.error(err instanceof Error ? err.message : '导入失败');
      } finally {
        setImportingIds((prev) => {
          const next = new Set(prev);
          next.delete(skill.id);
          return next;
        });
      }
    },
    [importFetch, onImported, discoverFetch],
  );

  // info 渲染状态图标
  const renderStatusIcon = useCallback((status: string) => {
    switch (status) {
      case 'registered':
        return <CheckOutlined />;
      case 'conflict':
        return <ExclamationCircleOutlined />;
      default:
        return <FolderOpenOutlined />;
    }
  }, []);

  // info 渲染操作按钮
  const renderActionButton = useCallback(
    (skill: SystemSkillCandidate) => {
      const isImporting = importingIds.has(skill.id);
      const isDisabled = skill.status !== 'available' || isImporting;

      if (skill.status === 'registered') {
        return (
          <Button size="small" disabled icon={<CheckOutlined />}>
            已导入
          </Button>
        );
      }

      if (skill.status === 'conflict') {
        return (
          <Button size="small" disabled icon={<ExclamationCircleOutlined />}>
            冲突
          </Button>
        );
      }

      return (
        <Button
          size="small"
          type="primary"
          loading={isImporting}
          disabled={isDisabled}
          icon={<ImportOutlined />}
          onClick={() => {
            void handleImport(skill);
          }}
        >
          导入
        </Button>
      );
    },
    [importingIds, handleImport],
  );

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title="系统技能发现"
      open={open}
      onCancel={handleClose}
      footer={false}
      width={640}
    >
      <ContentWrapper>
        {/* 搜索框 */}
        <SearchArea>
          <Input
            prefix={<SearchOutlined style={{ color: Color.TextDesc }} />}
            placeholder="搜索技能名称、描述..."
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            style={{ flex: 1 }}
            allowClear
          />
        </SearchArea>

        {/* 统计信息 */}
        <StatsRow>
          <span>
            共 {stats.total} 个技能
            {stats.available > 0 && (
              <Tag color="blue" style={{ marginLeft: 8 }}>
                可导入 {stats.available}
              </Tag>
            )}
            {stats.registered > 0 && (
              <Tag color="green" style={{ marginLeft: 4 }}>
                已导入 {stats.registered}
              </Tag>
            )}
            {stats.conflict > 0 && (
              <Tag color="red" style={{ marginLeft: 4 }}>
                冲突 {stats.conflict}
              </Tag>
            )}
          </span>
        </StatsRow>

        {/* 技能列表 */}
        <SkillList>
          {loading ? (
            <LoadingWrapper>
              <Spin tip="正在发现系统技能..." />
            </LoadingWrapper>
          ) : error ? (
            <EmptyWrapper>
              <Empty description={error} />
            </EmptyWrapper>
          ) : candidates.length === 0 ? (
            <EmptyWrapper>
              <Empty description="未发现系统技能" />
            </EmptyWrapper>
          ) : filteredCandidates.length === 0 ? (
            <EmptyWrapper>
              <Empty description="没有匹配的技能" />
            </EmptyWrapper>
          ) : (
            filteredCandidates.map((skill) => {
              // info 获取来源名称列表（去重）
              const sourceNames = Array.from(
                new Set(skill.placements.map((p) => p.sourceName)),
              ).join(', ');

              return (
                <SkillItem key={skill.id}>
                  {/* 状态图标 */}
                  <SkillIcon $status={skill.status}>
                    {renderStatusIcon(skill.status)}
                  </SkillIcon>

                  {/* 技能信息 */}
                  <SkillInfo>
                    <SkillNameRow>
                      <SkillName>{skill.name}</SkillName>
                      {sourceNames && <SourceTag>{sourceNames}</SourceTag>}
                    </SkillNameRow>
                    {skill.description && (
                      <SkillDesc>{skill.description}</SkillDesc>
                    )}
                    <SkillPath>{skill.directoryPath}</SkillPath>
                  </SkillInfo>

                  {/* 操作按钮 */}
                  {renderActionButton(skill)}
                </SkillItem>
              );
            })
          )}
        </SkillList>
      </ContentWrapper>
    </Modal>
  );
};