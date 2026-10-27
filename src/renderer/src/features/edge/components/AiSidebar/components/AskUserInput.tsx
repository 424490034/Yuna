// info [P4 待删除] 当前无引用：Edge 侧栏已切换 yuna 面板，问题输入框保留至 P4 清理
// info P2 修复: ask_user 问题输入框组件
// info 模型提问后前端展示问题 + 输入框，用户回复后调用 onSubmit
import { useState } from 'react';

interface AskUserInputProps {
  question: string;
  onSubmit: (answer: string) => void;
}

export function AskUserInput({ question, onSubmit }: AskUserInputProps) {
  const [answer, setAnswer] = useState('');

  const handleSubmit = () => {
    if (!answer.trim()) return;
    onSubmit(answer.trim());
    setAnswer('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div style={{
      padding: '8px 12px',
      margin: '8px 0',
      background: 'rgba(255,255,255,0.06)',
      borderRadius: '8px',
      border: '1px solid rgba(255,255,255,0.1)',
    }}>
      <div style={{
        fontSize: '13px',
        fontWeight: 500,
        marginBottom: '8px',
        color: 'rgba(255,255,255,0.85)',
      }}>
        {question}
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <input
          type="text"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入您的回复…"
          autoFocus
          style={{
            flex: 1,
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid rgba(255,255,255,0.15)',
            background: 'rgba(0,0,0,0.2)',
            color: '#fff',
            fontSize: '13px',
            outline: 'none',
          }}
        />
        <button
          onClick={handleSubmit}
          disabled={!answer.trim()}
          style={{
            padding: '6px 14px',
            borderRadius: '6px',
            border: 'none',
            background: !answer.trim() ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.85)',
            color: !answer.trim() ? 'rgba(255,255,255,0.4)' : '#000',
            fontSize: '13px',
            fontWeight: 500,
            cursor: !answer.trim() ? 'not-allowed' : 'pointer',
          }}
        >
          发送
        </button>
      </div>
    </div>
  );
}