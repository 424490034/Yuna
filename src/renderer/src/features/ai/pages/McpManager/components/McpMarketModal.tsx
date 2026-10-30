// info MCP 市场弹窗
// info 通过后端内置 Node.js 搜索 npm 注册表,一键安装 MCP server

import React, { useCallback, useState } from 'react';
import { Input, Button, List, Tag, message, Space, Spin, Tooltip } from 'antd';
import {
  SearchOutlined,
  DownloadOutlined,
  ApiOutlined,
  LinkOutlined,
  GlobalOutlined,
} from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useMcpAddServer,
  useMcpNpmSearch,
} from '../../../../../apis/aiRuntime/mcp';

// info 预设搜索 scope
const SCOPE_OPTIONS = [
  { label: '@modelcontextprotocol', value: '@modelcontextprotocol' },
  { label: '@mcpmarket', value: '@mcpmarket' },
  { label: '@gongrzhe', value: '@gongrzhe' },
  { label: '全局搜索', value: '' },
];

// info 外部 MCP 市场聚合(纯外链)
const EXTERNAL_MARKETS: ReadonlyArray<{
  name: string;
  url: string;
  desc: string;
}> = [
  {
    name: 'MCP World',
    url: 'https://www.mcpworld.com',
    desc: 'MCP server 聚合市场',
  },
  {
    name: 'BigModel MCP Market',
    url: 'https://bigmodel.cn/marketplace/index/mcp',
    desc: '智谱 BigModel MCP 市场',
  },
  {
    name: 'modelscope.cn',
    url: 'https://www.modelscope.cn/mcp',
    desc: '阿里魔搭社区 MCP',
  },
  {
    name: 'mcp.higress.ai',
    url: 'https://mcp.higress.ai/',
    desc: 'Higress MCP 市场',
  },
  { name: 'mcp.so', url: 'https://mcp.so/', desc: 'MCP.so 目录' },
  {
    name: 'smithery.ai',
    url: 'https://smithery.ai/',
    desc: 'Smithery MCP 平台',
  },
  {
    name: 'glama.ai',
    url: 'https://glama.ai/mcp/servers',
    desc: 'Glama MCP servers',
  },
  {
    name: 'pulsemcp.com',
    url: 'https://www.pulsemcp.com',
    desc: 'PulseMCP 目录',
  },
  {
    name: 'mcp.composio.dev',
    url: 'https://mcp.composio.dev/',
    desc: 'Composio MCP',
  },
  {
    name: 'MCP Servers(官方)',
    url: 'https://github.com/modelcontextprotocol/servers',
    desc: '官方参考实现仓库',
  },
  {
    name: 'Awesome MCP Servers',
    url: 'https://github.com/wong2/awesome-mcp-servers',
    desc: '社区精选清单',
  },
];

// info 搜索结果包
interface NpmPackageResult {
  name: string;
  description: string;
  version: string;
  npmLink: string;
  fullName: string;
  scope: string;
}

// info 内容容器
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-height: 400px;
`;

// info 搜索行
const SearchRow = styled.div`
  display: flex;
  gap: 8px;
`;

// info 结果项
const PkgName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  word-break: break-all;
`;

const PkgDesc = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.5;
`;

// info 组件 Props
interface McpMarketModalProps {
  open: boolean;
  onClose: () => void;
  onRefresh: () => void;
}

// info MCP 市场弹窗
export const McpMarketModal: React.FC<McpMarketModalProps> = ({
  open,
  onClose,
  onRefresh,
}) => {
  const [searchText, setSearchText] = useState('@modelcontextprotocol');
  const [searchResults, setSearchResults] = useState<NpmPackageResult[]>([]);
  const [installing, setInstalling] = useState<string | null>(null);
  const [searchResult, doSearch] = useMcpNpmSearch();
  const [, addServer] = useMcpAddServer();
  const searching = Boolean(searchResult?.loading);

  // info 搜索 npm
  const handleSearch = useCallback(async () => {
    const query = searchText.trim();
    if (!query) {
      message.warning('请输入搜索内容或选择一个 scope');
      return;
    }
    const result = await doSearch({ data: { query, size: 50 } });
    // info 后端返回路径: handler → { data: { packages } } → Axios 响应体 result.data = { data: { packages } }
    const responseBody = result.data as {
      data?: { packages?: NpmPackageResult[] };
    };
    const packages = responseBody?.data?.packages || [];
    setSearchResults(packages);
    if (packages.length === 0) {
      message.info('未找到匹配的 MCP package');
    }
  }, [searchText, doSearch]);

  // info 安装 MCP server
  const handleInstall = useCallback(
    async (pkg: NpmPackageResult) => {
      setInstalling(pkg.fullName);
      try {
        await addServer({
          data: {
            name: pkg.name,
            transport: 'stdio',
            command: 'npx',
            args: ['-y', pkg.fullName],
            env: {},
            autoStart: false,
            autoApproveTools: [],
            disabledTools: [],
            disabledAutoApproveTools: [],
            isTrusted: false,
            sortOrder: 0,
            isActive: true,
            shareWithOpenclaw: true,
            timeout: 120000,
            source: 'market',
          },
        });
        message.success(`已添加 ${pkg.name},请到列表中连接启用`);
        onRefresh();
      } catch (err) {
        message.error(
          `安装失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        setInstalling(null);
      }
    },
    [addServer, onRefresh],
  );

  // info 快速选择 scope
  const handleQuickSelect = useCallback((scope: string) => {
    setSearchText(scope);
  }, []);

  // info 打开外部市场链接(新窗口,noopener 防劫持)
  const handleOpenExternal = useCallback((url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title="MCP 市场"
      open={open}
      onCancel={onClose}
      footer={false}
      width={640}
    >
      <ContentWrapper>
        <SearchRow>
          <Input
            placeholder="输入 npm scope 或包名(如 @modelcontextprotocol)"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onPressEnter={handleSearch}
            prefix={<ApiOutlined />}
            style={{ flex: 1 }}
          />
          <Button
            type="primary"
            icon={<SearchOutlined />}
            onClick={handleSearch}
            loading={searching}
          >
            搜索
          </Button>
        </SearchRow>

        <Space size={4} wrap>
          {SCOPE_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              size="small"
              type={searchText === opt.value ? 'primary' : 'default'}
              onClick={() => handleQuickSelect(opt.value)}
            >
              {opt.label}
            </Button>
          ))}
          <Tooltip title="安装后出现在 Server 列表,需手动连接启用">
            <span
              style={{
                fontSize: FontSize.XSmall,
                color: Color.TextDesc,
                marginLeft: 8,
              }}
            >
              <LinkOutlined /> 点击安装后需手动连接
            </span>
          </Tooltip>
        </Space>

        <div style={{ maxHeight: 200, overflowY: 'auto' }}>
          {searching ? (
            <div style={{ textAlign: 'center', padding: 40 }}>
              <Spin />
            </div>
          ) : searchResults.length > 0 ? (
            <List
              dataSource={searchResults}
              renderItem={(item) => (
                <List.Item>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 12,
                      width: '100%',
                    }}
                  >
                    <div style={{ flex: 1, overflow: 'hidden' }}>
                      <PkgName>{item.fullName}</PkgName>
                      <PkgDesc>{item.description}</PkgDesc>
                      <div style={{ marginTop: 4 }}>
                        <Tag style={{ fontSize: 10 }}>{item.version}</Tag>
                        {item.scope && (
                          <Tag color="blue" style={{ fontSize: 10 }}>
                            {item.scope}
                          </Tag>
                        )}
                      </div>
                    </div>
                    <Button
                      type="primary"
                      size="small"
                      icon={<DownloadOutlined />}
                      loading={installing === item.fullName}
                      onClick={() => handleInstall(item)}
                    >
                      安装
                    </Button>
                  </div>
                </List.Item>
              )}
            />
          ) : (
            <div
              style={{
                textAlign: 'center',
                padding: 40,
                color: Color.TextDesc,
                fontSize: FontSize.Small,
              }}
            >
              在上方输入 scope 或包名搜索 MCP server
            </div>
          )}
        </div>

        {/* info 外部 MCP 市场聚合(纯外链跳转) */}
        <div
          style={{
            borderTop: `1px solid ${Color.BorderColorTwo}`,
            paddingTop: 12,
          }}
        >
          <div
            style={{
              fontSize: FontSize.Small,
              fontWeight: FontWeight.Medium,
              color: Color.TextColor,
              marginBottom: 8,
            }}
          >
            更多 MCP 市场
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
              gap: 8,
            }}
          >
            {EXTERNAL_MARKETS.map((market) => (
              <Tooltip key={market.name} title={market.desc}>
                <Button
                  size="small"
                  icon={<GlobalOutlined />}
                  onClick={() => handleOpenExternal(market.url)}
                  style={{ justifyContent: 'flex-start', textAlign: 'left' }}
                  block
                >
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {market.name}
                  </span>
                </Button>
              </Tooltip>
            ))}
          </div>
        </div>
      </ContentWrapper>
    </Modal>
  );
};
