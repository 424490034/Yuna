---
name: code-mate-github-copilot
description: Run GitHub Copilot CLI non-interactively for coding tasks. Use when the user asks to delegate work to GitHub Copilot CLI.
---

# GitHub Copilot CLI

## Run

1. Set the Bash working directory to the exact project the user named, and set a finite timeout (normally 10 minutes).
2. Check availability with `command -v copilot`. If it is missing, stop and ask the user to install GitHub Copilot CLI in the Code CLI settings panel.
3. Run one task and exit:

```bash
copilot -p "<prompt>"
```

Pass the prompt as one quoted argument. Parse the output and report stderr and the exit status on failure. Never start the interactive REPL or a login flow.

## Authentication And Permissions

If the tool reports missing login, API credentials, or provider configuration, stop and ask the user to finish GitHub Copilot CLI setup in the Code CLI settings panel. Never request, read, print, or copy credentials.

Keep tool access read-only by default. Grant edit or shell tools only when the user explicitly requested workspace changes. Do not use a permission-bypass mode.