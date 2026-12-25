/**
 * 模型库工具栏：搜索、系列/量化/状态筛选、排序与重新扫描。
 */
import type { ReactElement } from 'react';
import { Button, Input, Select } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import type {
  ModelLibrarySort,
  ModelSortKey,
  ModelStatusFilter,
} from '../utils/modelLibrary';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 工具栏容器
const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 10px 24px;
  padding: 10px 14px;
  border: 1px solid ${theme.border};
  border-radius: var(--void-radius-lg);
  background: ${theme.panel};
`;

// 搜索框容器
const SearchBox = styled.div`
  flex: 0 1 280px;
  min-width: 180px;
`;

// 结果数量
const ResultCount = styled.span`
  margin-left: auto;
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
  white-space: nowrap;
`;

// 排序字段选项
const SORT_OPTIONS: Array<{ value: ModelSortKey; labelKey: string }> = [
  { value: 'name', labelKey: 'llm.按名称' },
  { value: 'parameters', labelKey: 'llm.按参数量' },
  { value: 'context', labelKey: 'llm.按上下文' },
  { value: 'memory', labelKey: 'llm.按显存估算' },
  { value: 'status', labelKey: 'llm.按状态' },
];

// 状态筛选选项
const STATUS_OPTIONS: Array<{ value: ModelStatusFilter; labelKey: string }> = [
  { value: 'all', labelKey: 'llm.全部状态' },
  { value: 'ready', labelKey: 'llm.已就绪' },
  { value: 'loading', labelKey: 'llm.加载中' },
  { value: 'idle', labelKey: 'llm.未加载' },
  { value: 'unavailable', labelKey: 'llm.不可加载' },
];

// 模型库工具栏属性
interface LibraryToolbarProps {
  // 搜索关键词
  query: string;
  // 系列筛选值
  family: string;
  // 量化筛选值
  quantization: string;
  // 状态筛选值
  status: ModelStatusFilter;
  // 当前排序配置
  sort: ModelLibrarySort;
  // 可选的系列值
  familyOptions: string[];
  // 可选的量化值
  quantizationOptions: string[];
  // 当前展示数量
  visibleCount: number;
  // 模型总数
  totalCount: number;
  // 是否允许扫描
  canScan: boolean;
  // 扫描是否进行中
  scanning: boolean;
  // 修改关键词
  onChangeQuery: (value: string) => void;
  // 修改系列筛选
  onChangeFamily: (value: string) => void;
  // 修改量化筛选
  onChangeQuantization: (value: string) => void;
  // 修改状态筛选
  onChangeStatus: (value: ModelStatusFilter) => void;
  // 修改排序
  onChangeSort: (value: ModelLibrarySort) => void;
  // 触发重新扫描
  onScan: () => void;
}

// 模型库工具栏
export function LibraryToolbar(props: LibraryToolbarProps): ReactElement {
  // 界面翻译函数
  const t = useLocalLlmT();
  // 合并“全部”与动态选项
  const familyOptions = [
    { value: 'all', label: t('llm.全部系列') },
    ...props.familyOptions.map((value) => ({ value, label: value })),
  ];
  // 合并“全部”与动态量化选项
  const quantizationOptions = [
    { value: 'all', label: t('llm.全部量化') },
    ...props.quantizationOptions.map((value) => ({ value, label: value })),
  ];
  // 方向切换按钮的提示
  const directionLabel =
    props.sort.direction === 'asc'
      ? t('llm.当前升序，点击切换为降序')
      : t('llm.当前降序，点击切换为升序');

  return (
    <Toolbar>
      <SearchBox>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={t('llm.搜索模型名称、系列或量化')}
          aria-label={t('llm.搜索模型')}
          value={props.query}
          onChange={(event) => props.onChangeQuery(event.target.value)}
        />
      </SearchBox>
      <Select<string>
        value={props.family}
        options={familyOptions}
        aria-label={t('llm.按系列筛选')}
        onChange={props.onChangeFamily}
      />
      <Select<string>
        value={props.quantization}
        options={quantizationOptions}
        aria-label={t('llm.按量化筛选')}
        onChange={props.onChangeQuantization}
      />
      <Select<ModelStatusFilter>
        value={props.status}
        options={STATUS_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
        aria-label={t('llm.按状态筛选')}
        onChange={props.onChangeStatus}
      />
      <ResultCount>
        {t('llm.{{p0}} / {{p1}} 个模型', { p0: props.visibleCount, p1: props.totalCount })}
      </ResultCount>
      <Select<ModelSortKey>
        value={props.sort.key}
        options={SORT_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
        aria-label={t('llm.排序字段')}
        onChange={(key) => props.onChangeSort({ ...props.sort, key })}
      />
      <Button
        type="text"
        shape="circle"
        icon={props.sort.direction === 'asc' ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
        title={directionLabel}
        aria-label={directionLabel}
        onClick={() =>
          props.onChangeSort({
            ...props.sort,
            direction: props.sort.direction === 'asc' ? 'desc' : 'asc',
          })
        }
      />
      <Button
        icon={<ReloadOutlined />}
        title={t('llm.重新扫描模型目录')}
        aria-label={t('llm.重新扫描模型目录')}
        loading={props.scanning}
        disabled={!props.canScan || props.scanning}
        onClick={props.onScan}
      >
        {t('llm.重新扫描')}
      </Button>
    </Toolbar>
  );
}
