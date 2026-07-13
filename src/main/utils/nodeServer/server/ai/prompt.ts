// info Prompt 管理器 API handler
// info 对接 PromptStore 真实业务逻辑

import { PromptStore } from '../../store/ai/promptStore';
import { v4 as uuidV4 } from 'uuid';

// info 列表
export async function promptListHandler({
  requestBody,
}: {
  requestBody: { body: { search?: string } };
}): Promise<{ data: unknown }> {
  const prompts = await PromptStore.list(requestBody.body?.search);
  return { data: prompts };
}

// info 详情
export async function promptDetailHandler({
  requestBody,
}: {
  requestBody: { body: { id: string } };
}): Promise<{ data: unknown }> {
  const prompt = await PromptStore.getById(requestBody.body.id);
  return { data: prompt };
}

// info 创建
export async function promptCreateHandler({
  requestBody,
}: {
  requestBody: { body: { title: string; content: string } };
}): Promise<{ data: unknown }> {
  const { title, content } = requestBody.body;
  if (!title?.trim()) throw new Error('标题不能为空');
  if (!content?.trim()) throw new Error('内容不能为空');
  if (title.trim().length > 256) throw new Error('标题不能超过 256 字符');
  if (content.length > 100000) throw new Error('内容不能超过 100000 字符');

  const id = uuidV4();
  const prompt = await PromptStore.createPrompt(id, title.trim(), content);
  return { data: prompt };
}

// info 更新
export async function promptUpdateHandler({
  requestBody,
}: {
  requestBody: { body: { id: string; title?: string; content?: string } };
}): Promise<{ data: unknown }> {
  const { id, title, content } = requestBody.body;
  if (!id) throw new Error('缺少 id 参数');
  if (title !== undefined && title.trim().length > 256) throw new Error('标题不能超过 256 字符');
  if (content !== undefined && content.length > 100000) throw new Error('内容不能超过 100000 字符');

  const patch: { title?: string; content?: string } = {};
  if (title !== undefined) patch.title = title.trim();
  if (content !== undefined) patch.content = content;

  const result = await PromptStore.update(id, patch);
  if (!result) throw new Error('Prompt 不存在');
  return { data: result };
}

// info 删除
export async function promptDeleteHandler({
  requestBody,
}: {
  requestBody: { body: { id: string } };
}): Promise<{ data: unknown }> {
  const ok = await PromptStore.delete(requestBody.body.id);
  if (!ok) throw new Error('Prompt 不存在');
  return { data: { ok: true } };
}