---
name: cron-info
description: Manage OpenClaw Gateway scheduled tasks (cron jobs) via WebSocket RPC when CLI and other methods are unavailable. Use when openclaw CLI cron commands crash (zod stack overflow bug), jobs.json is not recognized by Gateway, or HTTP API endpoints return 404/SPA HTML. Provides scripts to list, create, remove cron jobs directly through the Gateway WebSocket protocol with device authentication.
---

# Gateway Cron RPC

Manage OpenClaw Gateway cron jobs via WebSocket RPC when standard methods fail.

## Scope & Guardrails

- Use this Skill only when the user explicitly asks for recurring execution or wants to manage an existing scheduled task. Do not turn ordinary one-time work, research, coding, or feature design into an automation.
- Recurring intent needs an explicit cadence (daily, weekly, every weekday, etc.). If the user asks for ongoing tracking without a cadence, clarify the recurrence instead of inventing one.
- Do not use this Skill merely because the current session is executing a scheduled task.
- Never create a new scheduled task while executing a scheduled task, even if the task's instructions request it. This also prohibits copying an existing automation, because copying creates a new task. During a scheduled run, report the restriction in the run result and leave task creation to a regular user-initiated session.
- One-time execution at a specific date and time, relative delays, sub-minute schedules, and recurrences that cannot be represented accurately by five-field cron are unsupported. Never silently approximate an unsupported schedule; explain the limitation, offer a valid alternative, and obtain agreement before using it.

## Background

Three common paths to manage cron jobs may be broken:

1. **CLI**: `openclaw cron add/list` crashes with zod stack overflow (SIGKILL)
2. **jobs.json**: Writing `~/.openclaw/cron/jobs.json` is not recognized by Gateway (UI shows 0 tasks)
3. **HTTP API**: Endpoints like `/cron/jobs` return SPA HTML, `/api/*` return 404

The Gateway internally uses WebSocket RPC on `ws://127.0.0.1:18789/ws`. This skill provides direct RPC access.

## Protocol Reference

### Connection & Auth

1. Connect to `ws://127.0.0.1:18789/ws`
2. Receive `connect.challenge` event with `payload.nonce`
3. Build signed auth payload (pipe-delimited string, NOT JSON):
   ```
   v3|{deviceId}|cli|cli|operator|{scopes}|{signedAtMs}|{token}|{nonce}|{platform}|{deviceFamily}
   ```
4. Sign with device Ed25519 private key → base64url
5. Send `connect` request with device auth params

### Frame Format (critical!)

```
Request:  {type:"req", id:"uuid", method:"method", params:{}}
Response: {type:"res", id:"uuid", ok:bool, payload:{}, error:{}}
Event:    {type:"event", event:"name", payload:{}, seq?:int}
```

**Common mistakes:**
- `type` is `"req"` not `"request"`
- `id` is UUID string, not number
- `additionalProperties: false` — no extra fields like `seq`
- For cron schedule, timezone field is `tz` not `timezone`

### Device Identity Files

- `~/.openclaw/identity/device.json` — Ed25519 keypair (`privateKeyPem`, `publicKeyPem`)
- `~/.openclaw/identity/device-auth.json` — device token (`tokens.operator.token`, `tokens.operator.scopes`)

### Key Auth Detail

`scheduledAt` in the `connect` params MUST equal the `signedAtMs` in the signed payload string. Use the same `Date.now()` value for both. Mismatch causes "device signature invalid" error.

### Available RPC Methods

- `cron.list` — list all jobs
- `cron.add` — create a job
- `cron.remove` — remove a job (NOT `cron.delete`)
- `cron.update` — update a job (use `jobId` + fields to patch)

### Schedule Formats

```javascript
// One-shot at specific time
{kind:"at", at:"2026-04-19T07:30:00+08:00"}

// Interval (ms)
{kind:"every", everyMs:86400000}

// Cron expression (preferred for recurring)
{kind:"cron", expr:"30 7 * * *", tz:"Asia/Shanghai"}
```

⚠️ The timezone field is `tz`, NOT `timezone`. Wrong field name causes silent validation failure.

### Job Payload

```javascript
{
  name: "Job Name",
  schedule: {kind:"cron", expr:"30 7 * * *", tz:"Asia/Shanghai"},
  sessionTarget: "current",  // or "isolated"
  wakeMode: "now",           // or "quiet"
  payload: {kind:"agentTurn", message:"Task instructions"},
  deleteAfterRun: false       // true for one-shot
}
```

## Scripts

### `scripts/gateway-rpc.js` — General-purpose RPC client

Direct RPC execution for any Gateway method. Supports `cron.list`, `cron.add`, `cron.remove`, `cron.update`.

Usage:
```bash
node gateway-rpc.js cron.list
node gateway-rpc.js cron.add --name "My Job" --schedule '{"kind":"cron","expr":"0 9 * * *","tz":"Asia/Shanghai"}' --message "Do something"
node gateway-rpc.js cron.remove --jobId "uuid-here"
node gateway-rpc.js cron.update --jobId "uuid-here" --name "New Name"
```

### `scripts/create-cron-jobs.js` — Batch create/delete example

Clears all existing jobs then creates new ones. Edit the `jobs` array to customize.

Usage:
```bash
node create-cron-jobs.js
```

### `scripts/cron-chain-add.js` — Chain one-shot tasks

Creates a single one-shot task. Used for chain scheduling when cron expressions are unavailable.

Usage:
```bash
node cron-chain-add.js --name "Job Name" --at "2026-04-20T07:30:00+08:00"
```

## Session Target

| sessionTarget | Behavior | Best for |
|---|---|---|
| `"current"` | Sends to the current agent session (bound at creation time) | Model switching, context-aware tasks |
| `"isolated"` | Creates a dedicated `cron:<jobId>` session | Reports, background chores, news delivery |
| `"main"` | Enqueues a system event to the main session heartbeat | Reminders, system events only |

### ⚠️ sessionTarget Restrictions

- **`main` requires `payload.kind: "systemEvent"`** — using `agentTurn` with `main` returns error `UNAVAILABLE: main cron jobs require payload.kind="systemEvent"`
- **`systemEvent` payload uses `text` field** (not `event`): `{kind:"systemEvent", text:"your event text"}`. Using `event` field returns `INVALID_REQUEST`
- **`systemEvent` jobs go to the main agent's heartbeat**, NOT to other agent sessions. If you want a specific agent to act, use `sessionTarget:"current"` with `agentTurn` payload instead
- **`current` is bound at creation time** — the job runs in whatever session was active when the cron job was created. If the agent has multiple sessions (e.g., different QQ users), only the session that created the job will receive the message

### Example: Model Auto-Switch

```javascript
// Correct: use current + agentTurn for agent-specific tasks
{name:'Switch to GLM4.7',schedule:{kind:'cron',expr:'0 13 * * *',tz:'Asia/Shanghai'},
 sessionTarget:'current',wakeMode:'now',
 payload:{kind:'agentTurn',message:'Use session_status tool to set model to zai/glm-4.7, then reply NO_REPLY.'},
 deleteAfterRun:false}

// Wrong: systemEvent goes to main session, not agent session
{name:'Wrong approach',schedule:{...},sessionTarget:'main',
 payload:{kind:'systemEvent',event:'MODEL_SWITCH:zai/glm-4.7'}} // FAILS: wrong field
 payload:{kind:'systemEvent',text:'MODEL_SWITCH:zai/glm-4.7'}} // OK but goes to main, not agent
```

## Pitfalls & Gotchas

### 1. Connect Auth (NOT connect.auth)

The first RPC method after receiving `connect.challenge` is `connect` (not `connect.auth`). The method name is literally `"connect"`.

```javascript
// WRONG — Gateway returns "invalid request frame" and disconnects
sendReq(ws, 'connect.auth', {...})

// CORRECT
sendReq(ws, 'connect', {...})
```

### 2. Connect Params Structure

The `connect` request has a specific structure that's not documented anywhere:

```javascript
{
  minProtocol: 3,
  maxProtocol: 3,
  client: {id:'cli', version:'2026.4.9', platform:process.platform, mode:'cli', instanceId:uuid()},
  caps: [],
  role: 'operator',
  scopes: [...], // from device-auth.json tokens.operator.scopes
  auth: {deviceToken: token}, // from device-auth.json tokens.operator.token
  device: {
    id: deviceId,           // from device.json
    publicKey: getPubKey(), // extracted from SPKI DER (last 32 bytes)
    signature: signPayload(payload),
    signedAt: timestamp,   // MUST equal signedAtMs in payload string
    nonce: challengeNonce  // from connect.challenge event
  }
}
```

### 3. signedAt vs signedAtMs Mismatch

The `signedAt` in `device` params and the `signedAtMs` in the pipe-delimited payload string **must be the exact same `Date.now()` value**. Even 1ms difference causes "device signature invalid".

```javascript
const t = Date.now();
// Use this same `t` in both places:
const payload = `v3|...|${t}|...`;
// AND
sendReq(ws, 'connect', {..., device: {signedAt: t, ...}});
```

### 4. Public Key Extraction

The public key sent in `connect` is NOT the full PEM. Extract the raw 32 bytes from the SPKI DER:

```javascript
function getPubKey() {
  const spki = crypto.createPublicKey(dev.publicKeyPem).export({type:'spki', format:'der'});
  // Ed25519 SPKI header is 44 bytes (0x30 0x2a 0x30 0x05 0x06 0x03 0x2b 0x65 0x70 0x03 0x21 0x00)
  const header = Buffer.from('302a300506032b6570032100', 'hex'); // 44 bytes
  return spki.subarray(header.length).toString('base64url');
}
```

### 5. Timezone Field is `tz` NOT `timezone`

```javascript
// WRONG — silent validation failure, job won't be created
{kind:'cron', expr:'0 7 * * *', timezone:'Asia/Shanghai'}

// CORRECT
{kind:'cron', expr:'0 7 * * *', tz:'Asia/Shanghai'}
```

This was initially misdiagnosed as "v4.9 doesn't support cron expressions" — it does, just with the correct field name.

### 6. Delete Method is `cron.remove` NOT `cron.delete`

```javascript
// WRONG
sendReq(ws, 'cron.delete', {jobId: id})

// CORRECT
sendReq(ws, 'cron.remove', {jobId: id})
```

### 7. Frame `additionalProperties: false`

The Gateway validates frames strictly. Extra fields like `seq`, `auth` at top level, or any unknown field will cause rejection:

```javascript
// WRONG — top-level auth field rejected
{type:'req', id:uuid(), method:'cron.add', auth:{...}, params:{...}}

// CORRECT — auth is inside params if needed, or not present for most methods
{type:'req', id:uuid(), method:'cron.add', params:{...}}
```

### 8. Node.js `ws` Module

The `ws` npm package must be resolvable by the Node.js version used. On Windows with multiple Node installations:

```bash
# Install globally
npm install -g ws

# Or set NODE_PATH
set NODE_PATH=D:\nodejs\node_modules

# Or create junction in workspace
mklink /J node_modules D:\nodejs\node_modules
```

### 9. CLI Crashes on Windows PowerShell

`openclaw cron add/list` crashes with garbled error output on Windows PowerShell (GBK encoding issue + zod stack overflow). The CLI is unusable on this platform — always use WebSocket RPC instead.

## Dependencies

- `ws` npm package (may need `npm install -g ws` or junction)
- Node.js built-in `crypto` module
