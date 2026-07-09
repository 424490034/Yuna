/**
 * 技能安装面板组件
 * 从 ClawHub 搜索并安装技能
 */
import { useEffect, useState, useCallback, useRef } from 'react';
import {
  SearchOutlined,
  InboxOutlined,
  CloseOutlined,
  ExclamationCircleOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Drawer } from '../../../../../components/Drawer';
import { LoadingSpinner } from '../../../components/common/LoadingSpinner';
import { invokeIpc } from '../../../lib/api-client';
import type { Skill, MarketplaceSkill } from '../../../types/skill';
import { isTimeoutOrRateLimitError } from '../utils/skill-helpers';

/* 安装面板属性 */
interface SkillInstallSheetProps {
  /* 是否打开 */
  open: boolean;
  /* 打开/关闭切换 */
  onOpenChange: (open: boolean) => void;
  /* 已安装技能列表 */
  installedSkills: Skill[];
  /* 安装中状态映射 */
  installing: Record<string, boolean>;
  /* 搜索结果 */
  searchResults: MarketplaceSkill[];
  /* 搜索中状态 */
  searching: boolean;
  /* 搜索错误 */
  searchError: string | null;
  /* 搜索回调 */
  onSearch: (query: string) => Promise<void>;
  /* 安装回调 */
  onInstall: (slug: string) => Promise<void>;
  /* 卸载回调 */
  onUninstall: (slug: string) => Promise<void>;
  /* 技能目录路径 */
  skillsDirPath: string;
}

/* 技能安装面板组件 */
export function SkillInstallSheet({
  open,
  onOpenChange,
  installedSkills,
  installing,
  searchResults,
  searching,
  searchError,
  onSearch,
  onInstall,
  onUninstall,
  skillsDirPath,
}: SkillInstallSheetProps) {
  /* 安装搜索关键词 */
  const [installQuery, setInstallQuery] = useState('');

  /* 使用 useRef 存储 onSearch 引用，避免 useEffect 依赖问题 */
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;

  /* 搜索关键词变化时触发搜索 */
  useEffect(() => {
    if (!open) {
      return;
    }

    const query = installQuery.trim();
    if (query.length === 0) {
      onSearchRef.current('');
      return;
    }

    const timer = setTimeout(() => {
      onSearchRef.current(query);
    }, 300);
    return () => clearTimeout(timer);
  }, [installQuery, open]);

  /* 面板关闭时重置搜索 */
  const handleOpenChange = useCallback(
    (newOpen: boolean) => {
      if (!newOpen) {
        setInstallQuery('');
      }
      onOpenChange(newOpen);
    },
    [onOpenChange],
  );

  /* 判断技能是否已安装 */
  const isSkillInstalled = useCallback(
    (skill: MarketplaceSkill) => {
      return installedSkills.some(
        (s) => s.id === skill.slug || s.name === skill.name,
      );
    },
    [installedSkills],
  );

  return (
    <Drawer
      open={open}
      placement="right"
      width={600}
      onClose={() => handleOpenChange(false)}
      isClose
      styles={{
        body: {
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          background: 'hsl(var(--card))',
        },
        content: {
          background: 'hsl(var(--card))',
        },
      }}
    >
        {/* 头部搜索区 */}
        <div className="px-7 py-6 border-b border-border">
          <h2 className="text-[24px] font-serif text-foreground font-normal tracking-tight">
            安装技能
          </h2>
          <p className="mt-1 text-[13px] text-foreground/70">
            从 ClawHub 搜索并安装技能
          </p>
          <div className="mt-4 flex flex-col md:flex-row gap-2">
            <div className="relative flex items-center bg-muted rounded-xl px-3 py-2 border border-border flex-1">
              <SearchOutlined
                style={{ fontSize: 16 }}
                className="shrink-0 text-muted-foreground"
              />
              <Input
                placeholder="搜索技能市场..."
                value={installQuery}
                onChange={(e) => setInstallQuery(e.target.value)}
                className="ml-2 h-auto border-0 bg-transparent p-0 shadow-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 text-[13px]"
              />
              {installQuery && (
                <button
                  type="button"
                  onClick={() => setInstallQuery('')}
                  className="text-foreground/50 hover:text-foreground shrink-0 ml-1"
                >
                  <CloseOutlined style={{ fontSize: 14 }} />
                </button>
              )}
            </div>
            <Button
              variant="outline"
              disabled
              className="h-10 rounded-xl border-border bg-transparent text-muted-foreground"
            >
              来源: ClawHub
            </Button>
          </div>
        </div>

        {/* 搜索结果区 */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {searchError && (
            <div className="mb-4 p-4 rounded-xl border border-destructive/50 bg-destructive/10 text-destructive text-sm font-medium flex items-center gap-2">
              <ExclamationCircleOutlined
                style={{ fontSize: 20 }}
                className="shrink-0"
              />
              <span>
                {isTimeoutOrRateLimitError(searchError.replace('Error: ', ''))
                  ? `搜索失败: ${searchError.replace('Error: ', '')}，技能目录: ${skillsDirPath}`
                  : '搜索失败，请重试'}
              </span>
            </div>
          )}

          {searching && (
            <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
              <LoadingSpinner size="lg" />
              <p className="mt-4 text-sm">搜索中...</p>
            </div>
          )}

          {!searching && searchResults.length > 0 && (
            <div className="flex flex-col gap-1">
              {searchResults.map((skill) => {
                const isInstalled = isSkillInstalled(skill);
                const isInstallLoading = !!installing[skill.slug];

                return (
                  <div
                    key={skill.slug}
                    className="group flex flex-row items-center justify-between py-3.5 px-3 rounded-xl hover:bg-muted transition-colors cursor-pointer border-b border-border last:border-0"
                    onClick={() =>
                      invokeIpc(
                        'shell:openExternal',
                        `https://clawhub.ai/s/${skill.slug}`,
                      )
                    }
                  >
                    <div className="flex items-start gap-4 flex-1 overflow-hidden pr-4">
                      <div className="h-10 w-10 shrink-0 flex items-center justify-center text-xl bg-muted border border-border rounded-xl overflow-hidden">
                        📦
                      </div>
                      <div className="flex flex-col overflow-hidden">
                        <div className="flex items-center gap-2 mb-1">
                          <h3 className="text-[15px] font-semibold text-foreground truncate">
                            {skill.name}
                          </h3>
                          {skill.author && (
                            <span className="text-xs text-muted-foreground">
                              • {skill.author}
                            </span>
                          )}
                        </div>
                        <p className="text-[13.5px] text-muted-foreground line-clamp-1 pr-6 leading-relaxed">
                          {skill.description}
                        </p>
                      </div>
                    </div>
                    <div
                      className="flex items-center gap-4 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {skill.version && (
                        <span className="text-[13px] font-mono text-muted-foreground mr-2">
                          v{skill.version}
                        </span>
                      )}
                      {isInstalled ? (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => onUninstall(skill.slug)}
                          disabled={isInstallLoading}
                          className="h-8 shadow-none"
                        >
                          {isInstallLoading ? (
                            <LoadingSpinner size="sm" />
                          ) : (
                            <DeleteOutlined style={{ fontSize: 14 }} />
                          )}
                        </Button>
                      ) : (
                        <Button
                          variant="default"
                          size="sm"
                          onClick={() => onInstall(skill.slug)}
                          disabled={isInstallLoading}
                          className="h-8 px-4 rounded-full shadow-none font-medium text-xs"
                        >
                          {isInstallLoading ? (
                            <LoadingSpinner size="sm" />
                          ) : (
                            '安装'
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!searching && searchResults.length === 0 && !searchError && (
            <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
              <InboxOutlined
                style={{ fontSize: 40 }}
                className="mb-4 opacity-50"
              />
              <p>
                {installQuery.trim()
                  ? '未找到匹配的技能'
                  : '输入关键词搜索技能'}
              </p>
            </div>
          )}
        </div>
      </Drawer>
  );
}
