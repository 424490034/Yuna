/**
 * 公司管理面板组件
 * 右侧抽屉容器，展示公司列表、搜索、状态摘要、创建公司、角色管理等
 * 交互模式与 MemberPanel 保持一致
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Input, Modal, Button } from 'antd';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import {
  PlusOutlined,
  CloseOutlined,
  BankOutlined,
  SearchOutlined,
  ImportOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import { useCompanyStore } from '../stores/companyStore';
import { useRoleStore } from '../stores/roleStore';
import { useCompanyList, useCompanyDelete, useRoleList } from '../../../apis';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  COMPANY_STATUS_CONFIG,
  COLLABORATION_MODE_CONFIG,
} from '../types/company';
import type { Company } from '../types/company';
import {
  CompanyPanelWrapper,
  CompanyPanelContent,
  CompanyPanelHeader,
  CompanyPanelTitle,
  SearchBarWrapper,
  StatusSummary,
  StatusItem,
  StatusDot,
  CompanyListScroll,
  CompanyCardWrapper,
  CardHeader,
  CompanyIcon,
  CompanyName,
  StatusTag,
  CompanyDesc,
  CardFooter,
  ModeTag,
  ActionRow,
  EmptyCompanyState,
  EmptyIcon,
  EmptyText,
  EmptySubText,
  RoleSectionDivider,
  RoleSectionHeader,
  RoleSectionTitle,
  RoleListArea,
  RoleItem,
  RoleItemIcon,
  RoleItemInfo,
  RoleItemName,
  RoleItemDesc,
  EmptyRoleState,
} from './CompanyPanelStyles';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';

/* 公司面板Props */
interface CompanyPanelProps {
  /* 是否可见 */
  visible: boolean;
  /* 关闭回调 */
  onClose: () => void;
}

/* 公司面板组件 */
export const CompanyPanel: React.FC<CompanyPanelProps> = ({
  visible,
  onClose,
}) => {
  const { containerId } = useWindowWrapperConfigContext();

  /* Store状态 */
  const companies = useCompanyStore((s) => s.companies);
  const total = useCompanyStore((s) => s.total);
  const loading = useCompanyStore((s) => s.loading);
  const activeCompanyId = useCompanyStore((s) => s.activeCompanyId);
  const searchKeyword = useCompanyStore((s) => s.searchKeyword);
  const setCompanies = useCompanyStore((s) => s.setCompanies);
  const setTotal = useCompanyStore((s) => s.setTotal);
  const setLoading = useCompanyStore((s) => s.setLoading);
  const setError = useCompanyStore((s) => s.setError);
  const setSearchKeyword = useCompanyStore((s) => s.setSearchKeyword);
  const setActiveCompanyId = useCompanyStore((s) => s.setActiveCompanyId);
  const showCompanyEditor = useCompanyStore((s) => s.showCompanyEditor);
  const removeCompany = useCompanyStore((s) => s.removeCompany);

  /* API Hook（仅使用fetch函数，不依赖response数据避免无限循环） */
  const [, companyListFetch] = useCompanyList();
  const [, deleteCompanyFetch] = useCompanyDelete();
  const [, roleListFetch] = useRoleList();

  /* 消息提示 */
  const { error: showError } = useMessage();

  /* 角色Store */
  const roles = useRoleStore((s) => s.roles);
  const setRoles = useRoleStore((s) => s.setRoles);
  const showRoleEditor = useRoleStore((s) => s.showRoleEditor);
  const showRepoImportDialog = useRoleStore((s) => s.showRepoImportDialog);

  /* 用ref保存fetch函数和store setter，避免useEffect依赖函数引用导致无限循环 */
  const companyListFetchRef = useRef(companyListFetch);
  companyListFetchRef.current = companyListFetch;
  const roleListFetchRef = useRef(roleListFetch);
  roleListFetchRef.current = roleListFetch;
  const deleteCompanyFetchRef = useRef(deleteCompanyFetch);
  deleteCompanyFetchRef.current = deleteCompanyFetch;
  const setCompaniesRef = useRef(setCompanies);
  setCompaniesRef.current = setCompanies;
  const setTotalRef = useRef(setTotal);
  setTotalRef.current = setTotal;
  const setLoadingRef = useRef(setLoading);
  setLoadingRef.current = setLoading;
  const setErrorRef = useRef(setError);
  setErrorRef.current = setError;
  const setRolesRef = useRef(setRoles);
  setRolesRef.current = setRoles;
  const searchKeywordRef = useRef(searchKeyword);
  searchKeywordRef.current = searchKeyword;

  /* 面板可见时加载数据（使用Promise回调处理响应，避免依赖response.data导致无限循环） */
  useEffect(() => {
    if (!visible) return;
    setLoadingRef.current(true);
    setErrorRef.current(null);
    companyListFetchRef
      .current({
        data: {
          page: 1,
          pageSize: 20,
          keyword: searchKeywordRef.current || null,
          status: null,
        },
      })
      .then((axiosResponse) => {
        const data = axiosResponse.data?.data;
        if (data) {
          setCompaniesRef.current(data.companies ?? []);
          setTotalRef.current(data.total ?? 0);
        }
      })
      .catch(() => {
        setErrorRef.current('加载公司列表失败');
      })
      .finally(() => {
        setLoadingRef.current(false);
      });
  }, [visible]);

  /* 选中公司时加载角色列表（使用Promise回调处理响应） */
  useEffect(() => {
    if (!visible || !activeCompanyId) return;
    roleListFetchRef.current({ data: null }).then((axiosResponse) => {
      const data = axiosResponse.data;
      if (data?.success && data.data) {
        setRolesRef.current(data.data ?? []);
      }
    });
  }, [visible, activeCompanyId]);

  /* 搜索输入变化 */
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchKeyword(e.target.value);
    },
    [setSearchKeyword],
  );

  /* 创建公司 */
  const handleCreate = useCallback(() => {
    showCompanyEditor(null);
  }, [showCompanyEditor]);

  /* 选中公司 */
  const handleSelectCompany = useCallback(
    (company: Company) => {
      setActiveCompanyId(company.id);
    },
    [setActiveCompanyId],
  );

  /* 编辑公司 */
  const handleEdit = useCallback(
    (e: React.MouseEvent, companyId: string) => {
      e.stopPropagation();
      showCompanyEditor(companyId);
    },
    [showCompanyEditor],
  );

  /* 删除公司 */
  const handleDelete = useCallback(
    (e: React.MouseEvent, company: Company) => {
      e.stopPropagation();
      Modal.confirm({
        title: `删除公司"${company.name}"`,
        content: '删除后不可恢复，确认删除？',
        okType: 'danger',
        okText: '确认删除',
        cancelText: '取消',
        getContainer: () =>
          containerId
            ? (document.querySelector(`#${containerId}`) as HTMLElement)
            : document.body,
        onOk: async () => {
          const result = await deleteCompanyFetchRef.current({
            data: { companyId: company.id },
          });
          if (result?.data?.success) {
            removeCompany(company.id);
          } else {
            showError(result?.data?.error?.message ?? '删除公司失败');
          }
        },
      });
    },
    [containerId, removeCompany, showError],
  );

  /* 活跃公司数 */
  const activeCount = useMemo(
    () => companies.filter((c) => c.status === 'active').length,
    [companies],
  );

  /* 停用公司数 */
  const inactiveCount = useMemo(
    () => companies.filter((c) => c.status === 'inactive').length,
    [companies],
  );

  /* 是否为空 */
  const isEmpty = useMemo(
    () => !loading && companies.length === 0,
    [loading, companies],
  );

  /* 当前选中的公司 */
  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId),
    [companies, activeCompanyId],
  );

  /* 打开仓库导入对话框 */
  const handleOpenRepoImport = useCallback(() => {
    showRepoImportDialog();
  }, [showRepoImportDialog]);

  /* 创建角色 */
  const handleCreateRole = useCallback(() => {
    showRoleEditor(null);
  }, [showRoleEditor]);

  return (
    <CompanyPanelWrapper $visible={visible}>
      <CompanyPanelContent>
        {/* 标题栏 */}
        <CompanyPanelHeader>
          <CompanyPanelTitle>公司管理</CompanyPanelTitle>
          <Button type="text" icon={<CloseOutlined />} onClick={onClose} />
        </CompanyPanelHeader>

        {/* 搜索栏 */}
        <SearchBarWrapper>
          <Input
            prefix={<SearchOutlined style={{ color: WhiteColor.TextDesc }} />}
            placeholder="搜索公司..."
            value={searchKeyword}
            onChange={handleSearchChange}
            allowClear
          />
        </SearchBarWrapper>

        {/* 状态摘要 */}
        <StatusSummary>
          <StatusItem>
            <StatusDot $color="#21c990" />
            活跃 {activeCount}
          </StatusItem>
          <StatusItem>
            <StatusDot $color="#f9c047" />
            停用 {inactiveCount}
          </StatusItem>
          <StatusItem style={{ marginLeft: 'auto', fontWeight: 500 }}>
            共 {total} 家
          </StatusItem>
        </StatusSummary>

        {/* 创建公司按钮 */}
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={handleCreate}
          style={{ marginBottom: 12, width: '100%' }}
        >
          创建公司
        </Button>

        {/* 公司列表 */}
        {isEmpty ? (
          <EmptyCompanyState>
            <EmptyIcon>
              <BankOutlined />
            </EmptyIcon>
            <EmptyText>暂无公司</EmptyText>
            <EmptySubText>点击「创建公司」开始配置团队</EmptySubText>
          </EmptyCompanyState>
        ) : (
          <CompanyListScroll>
            {companies.map((company, index) => {
              /* 状态配置 */
              const statusConfig = COMPANY_STATUS_CONFIG[company.status];
              /* 协作模式配置 */
              const modeConfig =
                COLLABORATION_MODE_CONFIG[company.policy.collaborationMode];
              /* 是否选中 */
              const isActive = activeCompanyId === company.id;

              return (
                <CompanyCardWrapper
                  key={company.id}
                  $active={isActive}
                  $index={index}
                  onClick={() => handleSelectCompany(company)}
                >
                  <CardHeader>
                    <CompanyIcon>{company.icon ?? '🏢'}</CompanyIcon>
                    <CompanyName>{company.name}</CompanyName>
                    {statusConfig && (
                      <StatusTag $color={statusConfig.color}>
                        {statusConfig.label}
                      </StatusTag>
                    )}
                  </CardHeader>
                  {company.description && (
                    <CompanyDesc>{company.description}</CompanyDesc>
                  )}
                  <CardFooter>
                    {modeConfig && (
                      <ModeTag>
                        {modeConfig.icon} {modeConfig.label}
                      </ModeTag>
                    )}
                    <ActionRow>
                      <Button
                        type="link"
                        size="small"
                        onClick={(e) => handleEdit(e, company.id)}
                      >
                        编辑
                      </Button>
                      <Button
                        type="link"
                        size="small"
                        danger
                        onClick={(e) => handleDelete(e, company)}
                      >
                        删除
                      </Button>
                    </ActionRow>
                  </CardFooter>
                </CompanyCardWrapper>
              );
            })}
          </CompanyListScroll>
        )}

        {/* 角色管理区域（选中公司时展示） */}
        {activeCompany && (
          <>
            <RoleSectionDivider />
            <RoleSectionHeader>
              <RoleSectionTitle>
                {activeCompany.icon ?? '🏢'} {activeCompany.name} 的角色
              </RoleSectionTitle>
              <Button
                type="link"
                size="small"
                icon={<ImportOutlined />}
                onClick={handleOpenRepoImport}
              >
                从仓库导入
              </Button>
            </RoleSectionHeader>
            <RoleListArea>
              {roles.length === 0 ? (
                <EmptyRoleState>
                  暂无角色，点击下方按钮创建或从仓库导入
                </EmptyRoleState>
              ) : (
                roles.map((role) => (
                  <RoleItem
                    key={role.id}
                    onClick={() => showRoleEditor(role.id)}
                  >
                    <RoleItemIcon>{role.icon ?? '👤'}</RoleItemIcon>
                    <RoleItemInfo>
                      <RoleItemName>{role.name}</RoleItemName>
                      <RoleItemDesc>
                        {role.description || role.role}
                      </RoleItemDesc>
                    </RoleItemInfo>
                  </RoleItem>
                ))
              )}
            </RoleListArea>
            <Button
              type="primary"
              icon={<UserAddOutlined />}
              onClick={handleCreateRole}
              style={{ marginTop: 8, width: '100%' }}
            >
              创建角色
            </Button>
          </>
        )}
      </CompanyPanelContent>
    </CompanyPanelWrapper>
  );
};
