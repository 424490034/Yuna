// info 导入 MCP 配置弹窗
// info 支持标准 mcpServers JSON 格式导入 + .dxt/.mcpb 包导入
import React, { useState, useCallback, useMemo } from 'react';
import { Input, Button, Alert, Tag, message, Tabs, Upload } from 'antd';
import { ImportOutlined, UploadOutlined, InboxOutlined } from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useMcpImportConfig, useMcpUploadPackage } from '../../../../../apis/aiRuntime/mcp';

// info 内容容器
const ContentWrapper = styled.div`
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

// info JSON 输入区
const JsonTextArea = styled(Input.TextArea)`
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
  font-size: ${FontSize.Small};
`;

// info 解析预览行
const PreviewLine = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColorTwo};
  font-size: ${FontSize.Small};
`;

// info 结果统计
const ResultStats = styled.div`
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
`;

// info 可滚动内容区域（最大高度400px，超出滚动）
const ScrollableBody = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

// info 底部固定操作区域
const FooterActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
  padding-top: 12px;
  border-top: 1px solid ${Color.BorderColorTwo};
  flex-shrink: 0;
`;

// info 包上传信息
const PackageInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 8px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColorTwo};
`;

// info 包信息行
const PackageInfoRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.TextColor};
`;

// info 拖拽上传区域
const { Dragger } = Upload;

// info Props
interface ImportConfigModalProps {
  open: boolean;
  onClose: () => void;
  onRefresh: () => void;
}

// info 标准 JSON 模板(含 stdio 和 http 示例)
const DEFAULT_TEMPLATE = `{
  "mcpServers": {
    "my-server": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
      "env": {}
    },
    "my-http-server": {
      "type": "http",
      "url": "https://api.example.com/mcp",
      "headers": {
        "Authorization": "Bearer your_api_key"
      }
    }
  }
}`;

export const ImportConfigModal: React.FC<ImportConfigModalProps> = ({
  open,
  onClose,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState('json');
  const [jsonText, setJsonText] = useState(DEFAULT_TEMPLATE);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [results, setResults] = useState<Array<{ name: string; success: boolean; error?: string }> | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [packageInfo, setPackageInfo] = useState<{ name?: string; version?: string } | null>(null);
  const [, importConfig] = useMcpImportConfig();
  const [, uploadPackage] = useMcpUploadPackage();

  // info 解析 JSON
  const parsed = useMemo(() => {
    setParseError(null);
    try {
      const obj = JSON.parse(jsonText);
      if (!obj.mcpServers || typeof obj.mcpServers !== 'object') {
        setParseError('缺少 "mcpServers" 字段');
        return null;
      }
      return obj.mcpServers as Record<string, unknown>;
    } catch (err) {
      if (jsonText.trim()) {
        setParseError(`JSON 解析错误: ${err instanceof Error ? err.message : String(err)}`);
      }
      return null;
    }
  }, [jsonText]);

  // info 服务器数量
  const serverCount = parsed ? Object.keys(parsed).length : 0;

  // info 确认导入
  const handleImport = useCallback(async () => {
    if (!parsed) return;
    setImporting(true);
    setResults(null);

    try {
      const response = await importConfig({ data: { mcpServers: parsed } });
      const importResults = response.data?.data?.results || [];
      setResults(importResults);

      const successCount = importResults.filter((r) => r.success).length;
      const failCount = importResults.length - successCount;

      if (failCount === 0) {
        message.success(`成功导入 ${successCount} 个 MCP Server`);
        onRefresh();
        onClose();
      } else {
        message.warning(`导入完成: ${successCount} 成功, ${failCount} 失败`);
      }
    } catch (err) {
      message.error(`导入失败: ${String(err)}`);
    } finally {
      setImporting(false);
    }
  }, [parsed, importConfig, onRefresh, onClose]);

  // info 关闭重置
  const handleClose = useCallback(() => {
    setJsonText(DEFAULT_TEMPLATE);
    setParseError(null);
    setResults(null);
    setImporting(false);
    setSelectedFile(null);
    setPackageInfo(null);
    setActiveTab('json');
    onClose();
  }, [onClose]);

  // info 选择文件
  const handleFileSelect = useCallback((file: File): boolean => {
    // info 校验扩展名
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'dxt' && ext !== 'mcpb') {
      message.error('仅支持 .dxt 或 .mcpb 格式的 MCP 包文件');
      return false;
    }

    // info 提取文件名（不含扩展名）作为包名预览
    const fileName = file.name.replace(/\.(dxt|mcpb)$/i, '');
    setSelectedFile(file);
    setPackageInfo({ name: fileName });
    return false; // 阻止自动上传
  }, []);

  // info 上传包文件
  const handleUploadPackage = useCallback(async () => {
    if (!selectedFile) return;
    setImporting(true);

    try {
      // info 使用 FileReader 将文件读取为 base64
      const fileReader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        fileReader.onload = () => {
          const result = fileReader.result as string;
          // info 去除 data:application/octet-stream;base64, 前缀
          const base64Data = result.split(',')[1] || result;
          resolve(base64Data);
        };
        fileReader.onerror = () => reject(new Error('文件读取失败'));
        fileReader.readAsDataURL(selectedFile);
      });

      // info 调用上传 API
      const response = await uploadPackage({
        data: {
          fileName: selectedFile.name,
          fileData: base64,
        },
      });

      const result = response.data?.data;
      if (result?.success) {
        message.success(`成功导入包: ${result.name || selectedFile.name}`);
        onRefresh();
        onClose();
      } else {
        message.error(`导入失败: ${result?.error || '未知错误'}`);
      }
    } catch (err) {
      message.error(`上传失败: ${String(err)}`);
    } finally {
      setImporting(false);
    }
  }, [selectedFile, uploadPackage, onRefresh, onClose]);

  // info Tab 配置
  const tabItems = useMemo(
    () => [
      {
        key: 'json',
        label: 'JSON 导入',
        children: (
          <ContentWrapper>
            <Description>
              粘贴符合标准格式的 JSON 配置，批量导入 MCP Server。
              支持 Claude Desktop / Cline 等工具的 mcpServers 格式，兼容 http/https 类型。
            </Description>
            <ScrollableBody>
              {/* 解析错误 */}
              {parseError && (
                <Alert title={parseError} type="error" showIcon closable />
              )}

              {/* JSON 输入 */}
              <JsonTextArea
                rows={10}
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  setResults(null);
                }}
                disabled={importing}
                placeholder={DEFAULT_TEMPLATE}
              />

              {/* 解析预览 */}
              {parsed && !parseError && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span style={{ fontSize: FontSize.Small, color: Color.TextSecondary }}>
                    发现 {serverCount} 个 Server 配置:
                  </span>
                  {Object.entries(parsed).map(([name, entry]) => {
                    const e = entry as Record<string, unknown>;
                    const rawType = ((e.type as string) || 'stdio').toLowerCase();
                    // info 预览时归一化类型显示(http/https → streamableHttp)
                    const displayType = rawType.includes('http') ? 'streamableHttp' : rawType;
                    const isStdio = displayType === 'stdio';
                    return (
                      <PreviewLine key={name}>
                        <Tag color="blue" style={{ margin: 0 }}>{displayType}</Tag>
                        <strong style={{ color: Color.TextColor }}>{name}</strong>
                        <span style={{ color: Color.TextDesc, fontSize: 11 }}>
                          {isStdio
                            ? `${e.command || 'npx'} ${(e.args as string[])?.join(' ') || ''}`
                            : (e.url as string) || (e.command as string) || ''}
                        </span>
                      </PreviewLine>
                    );
                  })}
                </div>
              )}

              {/* 导入结果 */}
              {results && results.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <ResultStats>
                    <span style={{ color: Color.Success }}>✅ {results.filter((r) => r.success).length} 成功</span>
                    {results.filter((r) => !r.success).length > 0 && (
                      <span style={{ color: Color.Error }}>
                        ❌ {results.filter((r) => !r.success).length} 失败
                      </span>
                    )}
                  </ResultStats>
                  {results.filter((r) => !r.success).map((r) => (
                    <Alert key={r.name} title={`${r.name}: ${r.error}`} type="error" showIcon />
                  ))}
                </div>
              )}
            </ScrollableBody>
          </ContentWrapper>
        ),
      },
      {
        key: 'package',
        label: '包导入',
        children: (
          <ContentWrapper>
            <Description>
              上传 .dxt 或 .mcpb 格式的 MCP 包文件，自动解析 manifest 并创建 MCP Server 配置。
            </Description>
            <ScrollableBody>
              {/* 拖拽上传区域 */}
              <Dragger
                name="file"
                multiple={false}
                accept=".dxt,.mcpb"
                showUploadList={false}
                beforeUpload={handleFileSelect as (file: File) => boolean}
                disabled={importing}
              >
                <p className="ant-upload-drag-icon">
                  <InboxOutlined />
                </p>
                <p className="ant-upload-text">点击或拖拽 .dxt / .mcpb 文件到此处</p>
                <p className="ant-upload-hint">单个文件，最大 100MB</p>
              </Dragger>

              {/* 已选文件信息 */}
              {selectedFile && (
                <PackageInfo>
                  <PackageInfoRow>
                    <UploadOutlined />
                    <strong>{selectedFile.name}</strong>
                    <span style={{ color: Color.TextSecondary }}>
                      ({(selectedFile.size / 1024).toFixed(1)} KB)
                    </span>
                  </PackageInfoRow>
                  {packageInfo?.name && (
                    <PackageInfoRow>
                      <span style={{ color: Color.TextSecondary }}>包名:</span>
                      <span>{packageInfo.name}</span>
                    </PackageInfoRow>
                  )}
                </PackageInfo>
              )}
            </ScrollableBody>
          </ContentWrapper>
        ),
      },
    ],
    [
      jsonText,
      parseError,
      importing,
      parsed,
      serverCount,
      results,
      selectedFile,
      packageInfo,
      handleFileSelect,
    ],
  );

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title="导入 MCP 配置"
      open={open}
      onCancel={handleClose}
      footer={false}
      width={600}
    >
      <Tabs
        activeKey={activeTab}
        onChange={(key) => {
          setActiveTab(key);
          setResults(null);
          setParseError(null);
        }}
        items={tabItems}
      />

      {/* 底部固定操作 */}
      <FooterActions>
        <Button onClick={handleClose} disabled={importing}>取消</Button>
        {activeTab === 'json' ? (
          <Button
            type="primary"
            icon={<ImportOutlined />}
            onClick={handleImport}
            loading={importing}
            disabled={!parsed || parseError !== null || serverCount === 0}
          >
            {importing ? '导入中...' : `导入 ${serverCount} 个 Server`}
          </Button>
        ) : (
          <Button
            type="primary"
            icon={<UploadOutlined />}
            onClick={handleUploadPackage}
            loading={importing}
            disabled={!selectedFile}
          >
            {importing ? '上传中...' : '上传并导入'}
          </Button>
        )}
      </FooterActions>
    </Modal>
  );
};