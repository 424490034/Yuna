/**
 * 视觉理解的外部 MCP 与 Skills 接入卡片：勾选宿主 MCP、添加外部 MCP、导入 SKILL.md 或新建技能提示词。
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Checkbox, Input, Modal, Select, Tooltip } from 'antd';
import { DeleteOutlined, FolderOpenOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';
import { useVisionExternal } from '../../hooks/useVisionExternal';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import styled from 'styled-components';
import { MetaLine, NoticeBar, PlinthCard, CardHead } from '../plinth/plinthPage.styles';

// 双列容器
const ExtGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 18px;
  @media (max-width: 1100px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

// 单列面板
const ExtCol = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 18px;
  border: 1px solid ${theme.borderSoft};
  background: ${theme.background};
`;

// 列头行
const ColHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
`;

// 弹窗表单纵向容器
const FormStack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// 可滚动列表
const ListBox = styled.div`
  max-height: 158px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// 列表项行
const RowItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 10px;
  background: ${theme.overlay};

  label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 12.5px;
    color: ${theme.textPrimary};
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

// 外部 MCP / Skills 接入卡
export function VisionExternalCard(): ReactElement {
  const ext = useVisionExternal();
  // 添加 MCP 弹窗开关
  const [mcpOpen, setMcpOpen] = useState(false);
  // 新建 Skill 弹窗开关
  const [skillOpen, setSkillOpen] = useState(false);
  // MCP 表单字段
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'streamableHttp' | 'sse'>('streamableHttp');
  const [command, setCommand] = useState('');
  const [argsText, setArgsText] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  // Skill 表单字段
  const [skillName, setSkillName] = useState('');
  const [skillContent, setSkillContent] = useState('');

  // 提交外部 MCP 表单
  const submitMcp = async (): Promise<void> => {
    if (ext.busy) return;
    const args = argsText.trim() ? argsText.trim().split(/\s+/) : [];
    const ok = await ext.addMcp({
      name: name.trim(),
      transport,
      ...(transport === 'stdio' ? { command: command.trim(), args } : { baseUrl: baseUrl.trim() }),
    });
    if (ok) {
      setMcpOpen(false);
      setName('');
      setCommand('');
      setArgsText('');
      setBaseUrl('');
    }
  };

  // 提交自定义 Skill
  const submitSkill = async (): Promise<void> => {
    const ok = await ext.addSkill({ name: skillName.trim(), content: skillContent.trim() });
    if (ok) {
      setSkillOpen(false);
      setSkillName('');
      setSkillContent('');
    }
  };

  return (
    <PlinthCard>
      <CardHead>
        <h2>外部 MCP / Skills 接入</h2>
      </CardHead>
      <MetaLine>
        勾选外部 MCP 后，模型会在看图/看视频问答时自动多步调工具（支持工具图片回传）；勾选 Skill 会把其方法指导注入视觉对话。
      </MetaLine>
      {ext.error ? <NoticeBar>外部接入提示：{ext.error}</NoticeBar> : null}
      <ExtGrid>
        <ExtCol>
          <ColHead>
            <span>外部 MCP 服务（已启用 {ext.view.enabledServerIds.length} 个）</span>
            <div>
              <Tooltip title="刷新宿主 MCP 列表">
                <Button size="small" type="text" aria-label="刷新 MCP" icon={<ReloadOutlined />} loading={ext.busy} onClick={() => void ext.refresh()} />
              </Tooltip>
              <Button size="small" type="primary" icon={<PlusOutlined />} disabled={ext.busy} onClick={() => setMcpOpen(true)}>
                添加外部 MCP
              </Button>
            </div>
          </ColHead>
          <ListBox>
            {ext.loading ? <MetaLine>正在读取 MCP 列表…</MetaLine> : null}
            {!ext.loading && ext.view.mcpServers.length === 0 ? (
              <MetaLine>暂未发现已配置的 MCP 服务，点击右上角「添加外部 MCP」接入。</MetaLine>
            ) : null}
            {ext.view.mcpServers.map((s) => (
              <RowItem key={s.id}>
                <Checkbox checked={ext.view.enabledServerIds.includes(s.id)} disabled={ext.busy} onChange={() => ext.toggleServer(s.id)}>
                  <span title={`${s.transport}${s.isActive ? '' : '（未启用）'}`}>
                    {s.name}{s.addedByVision ? '（外部新增）' : ''}
                  </span>
                </Checkbox>
                {s.addedByVision ? (
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`移除 ${s.name}`} title="移除此外部 MCP" disabled={ext.busy} onClick={() => void ext.removeItem('mcp', s.id)} />
                ) : null}
              </RowItem>
            ))}
          </ListBox>
        </ExtCol>

        <ExtCol>
          <ColHead>
            <span>外部 Skills 技能（已启用 {ext.view.enabledSkillIds.length} 个）</span>
            <div>
              <Button size="small" icon={<FolderOpenOutlined />} loading={ext.busy} disabled={ext.busy} onClick={() => void ext.addSkill({ pickFolder: true })}>
                导入 SKILL.md
              </Button>
              <Button size="small" type="primary" icon={<PlusOutlined />} disabled={ext.busy} onClick={() => setSkillOpen(true)}>
                新建技能
              </Button>
            </div>
          </ColHead>
          <ListBox>
            {ext.view.skills.length === 0 ? (
              <MetaLine>暂无外部技能。可导入包含 SKILL.md 的文件夹，或直接新建技能提示词。</MetaLine>
            ) : null}
            {ext.view.skills.map((s) => (
              <RowItem key={s.id}>
                <Tooltip title={s.content.slice(0, 160)}>
                  <Checkbox checked={ext.view.enabledSkillIds.includes(s.id)} disabled={ext.busy} onChange={() => ext.toggleSkill(s.id)}>
                    <span>{s.name}</span>
                  </Checkbox>
                </Tooltip>
                <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`删除 ${s.name}`} title="删除此技能" disabled={ext.busy} onClick={() => void ext.removeItem('skill', s.id)} />
              </RowItem>
            ))}
          </ListBox>
        </ExtCol>
      </ExtGrid>

      <Modal
        title="添加外部 MCP 服务器"
        open={mcpOpen}
        rootClassName="local-llm-modal"
        getContainer={getYunaRootPopupContainer}
        okText="添加并连接"
        cancelText="取消"
        confirmLoading={ext.busy}
        okButtonProps={{ disabled: ext.busy || !name.trim() || (transport === 'stdio' ? !command.trim() : !baseUrl.trim()) }}
        onOk={() => void submitMcp()}
        onCancel={() => { if (!ext.busy) setMcpOpen(false); }}
      >
        <FormStack>
          <Select
            value={transport}
            options={[
              { value: 'streamableHttp', label: 'HTTP 远程接口（streamableHttp）' },
              { value: 'sse', label: 'SSE 远程接口' },
              { value: 'stdio', label: '本地命令（stdio）' },
            ]}
            onChange={(v) => setTransport(v)}
          />
          <Input value={name} placeholder="服务名称，例如 my-vision-tools" onChange={(e) => setName(e.target.value)} />
          {transport === 'stdio' ? (
            <>
              <Input value={command} placeholder="启动命令，例如 npx 或 node" onChange={(e) => setCommand(e.target.value)} />
              <Input value={argsText} placeholder="参数（用空格分隔），例如 -y @modelcontextprotocol/server-filesystem" onChange={(e) => setArgsText(e.target.value)} />
            </>
          ) : (
            <Input value={baseUrl} placeholder="服务地址，例如 https://example.com/mcp" onChange={(e) => setBaseUrl(e.target.value)} />
          )}
        </FormStack>
      </Modal>

      <Modal
        title="新建外部技能（提示词方法）"
        open={skillOpen}
        rootClassName="local-llm-modal"
        getContainer={getYunaRootPopupContainer}
        okText="保存并启用"
        cancelText="取消"
        confirmLoading={ext.busy}
        okButtonProps={{ disabled: ext.busy || !skillContent.trim() }}
        onOk={() => void submitSkill()}
        onCancel={() => { if (!ext.busy) setSkillOpen(false); }}
      >
        <FormStack>
          <Input value={skillName} placeholder="技能名称，例如：票据字段结构化" onChange={(e) => setSkillName(e.target.value)} />
          <Input.TextArea rows={5} value={skillContent} placeholder="描述这项技能的分析步骤、格式要求或检查清单（会注入系统提示）" onChange={(e) => setSkillContent(e.target.value)} />
        </FormStack>
      </Modal>
    </PlinthCard>
  );
}
