/** 生成 USER.md 内容 */
export function generateUserMd(userName: string): string {
  const today = new Date().toISOString().split('T')[0];

  return `# USER.md — ${userName}的档案

*这是你服务的用户档案，由 aiKK 人格系统生成*

---

## 基本信息

- **称呼**：${userName}
- **创建时间**：${today}

## 偏好设置

*随着使用，${userName} 的偏好会在这里积累*

### 工作偏好
- （待补充）

### 沟通偏好
- （待补充）

### 技术偏好
- （待补充）

## 重要项目

*${userName} 的重要项目信息会在这里记录*

## 注意事项

*需要特别注意的事项会在这里记录*

---

*这个档案会随着使用不断丰富。每次重要交互后，考虑更新相关信息。*
`;
}
