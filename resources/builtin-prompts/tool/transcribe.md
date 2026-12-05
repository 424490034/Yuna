---
key: tool.transcribe
title: 音频转写提示
category: tool
version: 1
description: 音频文件转写工具（模型可见描述）
readonly: true
---

Transcribe an audio file from the workspace or an absolute path.
Use it when the user provides a recording and asks for its text.
Returns JSON: { "text": string, "engine": "local" | "cloud" }.
