/** sendMessage 请求参数（被 chat.ts 和 types.ts import） */
export interface SendMessageParams {
  text: string;
  attachments?: Array<{
    fileName: string;
    mimeType: string;
    fileSize: number;
    stagedPath: string;
    preview: string | null;
  }>;
  targetAgentId?: string | null;
  skills?: string[];
}
