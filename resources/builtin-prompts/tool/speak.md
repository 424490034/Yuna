---
key: tool.speak
title: 语音合成提示
category: tool
version: 2
description: 文本转 wav 并可立即播放的工具（模型可见描述）
readonly: true
---

Generate a speech audio file from text and write it to a wav file.
Use it when the user asks to read text aloud or to produce an audio file from text; the engine and voice follow the configured speech profile.
Set play=true to play the audio immediately after synthesis.
Returns JSON: { "filePath": string, "played": boolean }.
