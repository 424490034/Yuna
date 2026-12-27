# Super Agent and coding agent: how they work together

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/super-agent-coding-agent.md) · [Super Agent](super-agent.md) · [coding agent](coding-agent.md)

## One-sentence positioning

**Super Agent owns "why it should be done, how far along it is, and who we are waiting for"; coding agent owns "how to get it right in a real workspace."** Linking them does not merge the two entry points; it builds a handoff chain between the two layers with a clear goal, an explicit workspace, visible progress, and verifiable results.

## Draw the responsibilities first

| Concern | Super Agent | coding agent |
| --- | --- | --- |
| **Goal** | Manage requirements, priorities, cross-project progress, and long-term follow-up | Handle a concrete development goal in the current workspace |
| **Context** | Requirement cards, project memory, Bot responsibilities, and ongoing conversation | Real files, project rules, tool results, and the current conversation |
| **Action** | Break down work, choose a Bot, start a development delegation, wait, and follow up | Read, search, edit files, run commands, run tests, and inspect diffs |
| **State** | To do, in progress, waiting for you, completed, and who owns it | Conversation, plan, tool steps, approvals, and background tasks |
| **Result** | Whether there is a deliverable to accept, where it is blocked, and what comes next | Which files changed, what ran, and whether verification passed |
| **Constraint** | Only a Bot with a bound workspace can take development work | Execute within the assigned workspace and permissions, under rules and confirmation policy |

They can share one desktop, model settings, and local workspaces, but do not merge responsibilities: Super Agent does not edit code in place of coding agent, and coding agent does not take on cross-project long-term requirements and scheduling.

## The linkage chain

```mermaid
flowchart LR
    A["Requirement card / project"] --> B["Bot understands and breaks down"]
    B --> C{"Workspace bound?"}
    C -->|"No"| X["Block before dispatch<br/>bind a workspace first"]
    C -->|"Yes"| D["Development delegation<br/>goal · scope · acceptance"]
    D --> E["coding agent conversation<br/>read · edit · verify"]
    E --> F{"Needs a human decision?"}
    F -->|"Yes"| G["Waiting for you"]
    G --> E
    F -->|"No"| H["Changes · tests · diff"]
    H --> I["Result returns to the task"]
    I --> A
```

The chain runs in two directions: Super Agent hands goals and context into the workspace; coding agent sends back real changes, verification results, and blockers. Neither side needs to copy the other's complete records, but both must point to the same delegation.

## How a development delegation is handed over

### 1. First turn the goal into a task that can be accepted

Super Agent turns a sentence into a concrete development goal: what to change, where, what is out of scope, and what counts as done. Requirement cards and projects hold long-term background; a specific delegation holds the deliverable for this round.

Not every conversation should trigger coding agent. Looking up information, organizing material, writing a message, or discussing an approach can stay in Super Agent. Only work that must act on a real code workspace and should produce a verifiable result is worth a development delegation.

### 2. A workspace binding is a precondition for delegation

- **Bind first, then dispatch.** A Bot may bind one or more local workspaces; a Bot without a bound workspace cannot take development work. Dispatch is blocked before it begins rather than letting coding agent guess a project path.
- **Every workspace must exist and be valid.** Before dispatch, confirm the target directory still exists; a broken binding must be fixed and must not silently fall back to some default directory.
- **A binding is also protection.** A workspace bound to a Bot is protected from deletion or closing until the binding is removed, so long-running work does not suddenly lose its working directory.
- **A binding is not exclusive ownership.** Several Bots can use the same workspace; the system does not automatically eliminate concurrent write conflicts. When developing in parallel in one workspace, divide file scopes or arrange work serially.

### 3. A delegation must carry the handoff information

A clear development delegation should state at least five things:

| Handoff item | What to state | Why |
| --- | --- | --- |
| **Goal** | The specific result to implement, fix, or investigate | Prevent a vague direction from making the executor guess |
| **Workspace and scope** | Which bound workspace to use; which directories, modules, or files are in scope and which should not be touched | Keep actions inside authorized bounds |
| **Necessary context** | Related requirements, user feedback, project conventions, reproduction details, and known constraints | Save coding agent from asking for the background all over again |
| **Acceptance** | Expected behavior, tests or checks to run, and how completion is proven | Turn "done" into a checkable result |
| **What to return** | Change summary, verification results, open issues, and decisions for a human | Let Super Agent update the task and plan the next step |

Handoff context is not better when longer. Carry only background relevant to the current goal, and keep full files and tool history in the coding agent conversation in the workspace, so the two sides' states are less likely to drift apart.

### 4. Execution happens in a dedicated coding agent conversation

A development delegation corresponds to a coding agent conversation in the target workspace. Reading files, editing code, running commands, testing, and reviewing diffs all happen in that conversation, not as prose written by Super Agent.

- **Progress is inspectable.** In coding agent you can see the concrete steps, tool calls, and diffs; Super Agent keeps the requirement-level task record and result summary.
- **The window is a place to observe and take over.** Even if no coding agent window is open, Super Agent can start a delegation; the system opens or reuses a window as needed so you can inspect and intervene.
- **Execution capability is not rebuilt.** If the work itself still needs multiple roles, coding agent uses its agent teams internally; Super Agent keeps tracking requirements and delivery instead of building a second coding team.
- **Failure does not become silent success.** A created conversation only means the delegation was sent; only a real reply, tool activity, pending item, or workspace change shows the work is advancing. A delegation that cannot start, has an invalid directory, or never responds should explicitly fail or be retried, not pass off an idle conversation as completion.

### 5. Waiting, stepping in, and returning

- **"Waiting for you" is part of the handoff.** When coding agent needs approval, more information, or a choice, the task stops for a person; Super Agent neither approves on their behalf nor assumes consent because a window was closed.
- **The window may close, but the task must end in a clear state.** The coding agent window is an execution and inspection surface, not the task state itself; do not use closing a window in place of stopping or cancelling. To end a delegation, explicitly abort it in the task or corresponding conversation and converge the Super Agent task to an explicit final state, instead of showing complete while work is still running.
- **Only verified work returns as deliverable.** A result should at least say what changed, what checks ran, what passed, and what did not. Failed tests, incomplete edits, or remaining blockers keep the work unfinished and state what remains.
- **Results return to the task; evidence stays in the workspace.** Super Agent's requirement card and task record update conclusions and next steps; real changes, command output, and diffs remain in the coding agent conversation and workspace, where you can follow up or rework.
- **Rework can continue.** If the result misses acceptance, prefer continuing in the same workspace conversation with feedback, preserving files already read and edits already made; when another route is needed, start a new conversation and explain why.

## How permissions and configuration link

### Two layers of authorization, both required

Linking is not a shortcut around permissions. It has two independent checks:

1. **Super Agent's delegation boundary.** A Bot can only hand development work to the workspaces it has bound; an unbound target is blocked before dispatch.
2. **coding agent's execution boundary.** Inside an authorized workspace, tool permission rules, restricted directories, approval policy, and cost budgets still apply; a delegation from Super Agent does not gain extra permissions.
- **Pause and stop have different scopes.** Clicking pause in the coding agent interface does not freeze development delegations from Super Agent; Super Agent tasks follow their own task flow. To stop a delegation, explicitly abort it in the corresponding task or execution conversation.

So a Bot being able to take work on a project does not mean it may run anything in that project; and being able to edit a file in coding agent does not mean Super Agent may read the whole computer. Rules, approvals, and budgets still take effect when actions actually happen.

### Share configuration without duplication or overwriting

- **Direct model import affects only Super Agent.** Super Agent can import configured model services from coding agent to avoid filling them in again; this direct import path only adds or reuses model entries on the Super Agent side and does not change coding agent's model or provider configuration.
- **Through a local model gateway, Super Agent stores no upstream keys.** This path creates, reuses, or starts a local model gateway in the application and records Super Agent's connection association; it reuses existing model configuration without overwriting existing model services or providers.
- **Workspace rules and Skills take effect on the executing side.** coding agent reads project rules, Skills, and tool configuration in the conversation; Super Agent's Bot responsibilities, requirements, and long-term memory stay on the Super Agent side and are passed selectively as delegation context.
- **Ordinary conversations do not link automatically.** Only an explicitly established development delegation connects the two sides; coding agent conversations with no delegation are not automatically treated as Super Agent tasks, and private Super Agent conversations are not automatically exposed to every workspace.

## Delivery evidence and completion criteria

Super Agent can track tasks, but neither "a conversation was created" nor "the agent says it is done" substitutes for delivery. A development result should carry at least three kinds of evidence:

| Evidence | Minimum content | How to judge it |
| --- | --- | --- |
| **Changes** | Which files changed; if no code change is needed, the basis and reason | Use the real diff; no code edit in an investigation is not a failure |
| **Verification** | Tests, builds, or checks actually run and their results; explicitly mark checks not run | Passed, failed, and not run must not be conflated, and plans are not results |
| **Remaining work and risks** | Blockers, unfinished work, unverified assumptions, and points for a human decision | Blocked work is not deliverable; stop when a person must decide |

- **Keep summary and evidence separate.** Requirement cards and task records retain the conclusion, state, and next steps for tracking; full diffs, command output, and test logs stay in the coding agent conversation and workspace, ready to open and check.
- **Started is not passed.** A reply, tool call, or "tests started" only shows work is advancing; passing tests, complete edits, and a visibly satisfied goal are what bring work close to delivery.
- **No change can be the right answer.** For investigation, reproduction, or audit tasks, if evidence shows code should not change, delivering the conclusion, basis, and limits is more reliable than editing code just to have a diff.
- **Final acceptance belongs to a person.** The system can organize work for acceptance, but whether it is acceptable in the business sense still belongs to a human; neither models, tests, nor status labels can make that commitment for them.

## Concurrency and conflicts

Super Agent can have several Bots serve one workspace, but a workspace binding is neither a file lock nor an isolated sandbox. With several tasks at once, distinguish "observation that can run in parallel" from "writes that may overwrite each other":

- **Read-only tasks can run in parallel.** Several investigations, explanations, or test plans can work in one workspace; they share the source of truth, but reading old content does not mean files have not changed since.
- **Divide scope before writing.** Assign different directories, modules, or files to different tasks, and run dependent steps one after another. Avoid concurrent edits to the same file rather than leaving automatic merging for later.
- **A binding is not exclusive.** Several Bots may bind the same workspace, and people may edit it at the same time; the system does not therefore resolve conflicts automatically.
- **Conflicts stop explicitly.** Before writing, committing, or returning results, if a target file was changed by another task or a person, stop and show the affected paths, diffs, and unfinished reasons so a human can merge, discard one change, or repartition the work.
- **Re-read after takeover.** If a person has taken over editing, reread relevant files and latest diffs before resuming automated work; do not overwrite human edits based on assumptions from before the pause.
- **Task records prevent duplicate delivery.** Tasks split from one requirement should show each scope and output; when several report the same fix, a person should confirm what to keep and which commit owns it.

## Disconnects and retries

The link spans multiple windows and runtime stages: a window may close, a connection may break, a model service may fail, or a backend may restart. Recovery cannot assume every step happens exactly once:

| Where it happens | Possible state | Safe approach |
| --- | --- | --- |
| **Before dispatch** | Workspace unbound, path invalid, or permission missing | Reject before starting and state why; dispatch again after fixing |
| **At startup** | Conversation exists, but no reply, tool activity, or pending item yet | Treat as not truly started; abort this attempt before redispatching, and keep the reason |
| **During execution** | Files read, code edited, or commands run | Inspect existing workspace and conversation results first, then decide whether to continue in the same conversation, correct scope, or undo by human decision; do not silently replay another round of writes |
| **Result return failed** | coding agent has produced results, but Super Agent did not receive them | Reread that task's conversation, diffs, and task record; recover the result before rerunning the whole job |
| **Disconnect while waiting for approval** | Turn stopped where a person must allow or decide | Keep the waiting state and show the original request; after reconnection a person still handles it, never auto-approval |

- **Judge read-only and write retries differently.** Read-only actions such as fetching and searching can be retried safely; writing files, running commands, committing, pushing, or sending outward may already have taken effect, so verify whether the previous attempt left a result before retrying.
- **Bound retries.** Automatic retry should have a count and delay; after repeated failures, return the last error, attempted actions, and current evidence to "Waiting for you" instead of looping forever.
- **State follows evidence.** After recovery, show the last confirmed step, known edits, pending questions, and next action; do not keep showing a stale "in progress" or treat lost contact as "completed".
- **Cancellation also converges.** When the user cancels or stops, confirm whether coding agent still has a running turn or background task; edits already made stay in the workspace and diffs for a person to keep or undo.

## What "waiting for you" means

"Waiting for you" is not an ordinary message but an explicit task signal: who is waiting, for what, what it affects, and where to respond. Different situations call for different next steps:

| Trigger | What the person does | How work continues |
| --- | --- | --- |
| **A tool or command needs approval** | Review the concrete action, arguments, and risk; allow or deny | Allowed returns to execution; denial prevents that action's side effect and keeps the reason |
| **More information or a choice is needed** | Answer the question or choose among options | Continue from the current point with the new information, without losing what was already read |
| **Workspace or authorization is invalid** | Bind a valid directory again, fix permissions, or adjust restricted policy | Redispatch or retry from a safe point after fixing |
| **Tests fail or delivery evidence is insufficient** | The agent keeps fixing, or a person decides to accept remaining risk, narrow scope, or stop | Do not pass "committed" off as complete; keep the failure reasons and remaining items |
| **A person cancels or takes over** | Abort this delegation or edit directly in coding agent | Record the terminal state; keep existing edits and reread files before resuming automation |

- **Approval scope must be explicit.** An approval may allow one request only, or—when the user explicitly chooses—apply to similar operations for this session, or be written into rules so similar operations pass automatically later; permission never widens silently. New commands, directories, external actions, or other sessions still follow the applicable rules, and the interface should show what this allowance covers.
- **Closing the interface is not consent.** Without an interactive surface, actions requiring a question do not pass automatically; an approval wait timing out must not be written as success.
- **Waiting must be locatable.** A task should point to the corresponding coding agent conversation and specific pending item; after an answer or action, both sides update together so the needed decision is not buried in chat history.

## Why it is designed this way

### Separate responsibilities so results stay clear

If Super Agent drove code work directly, requirements, execution, and verification would blur together; if coding agent owned long-term tracking, every project would become an isolated conversation. Separating "what to do and how far along it is" from "how to get it right in code" lets each entry point be complete on its own and lets the handoff check whether work is really done.

### The workspace is the shared source of truth

Requirement discussions can be abstract, but code results must be concrete. Binding a workspace lands the delegation on a real directory; changes go back to files, verification goes back to commands and diffs, and state is not built from hearsay but can be reviewed.

### Explicit handoff, least authorization

Only dispatched tasks, bound workspaces, and granted actions enter the linked scope. Settling boundaries at handoff is more reliable than trying to enforce them mid-execution with prompt wording alone.

### Visible process builds the confidence to delegate

The danger in long work is not just failure, but not knowing whether it really started, whether it is stuck on approval, or whether "a conversation was created" is being counted as "completed." Show delegation state, wait reasons, verification results, and real changes separately so a person can step in at key points instead of watching the whole flow.

## Recommendations

- **Use coding agent directly for small changes in one project.** Do not introduce requirement cards and Bots just for a simple task.
- **Use Super Agent when ongoing follow-up or cross-project coordination is needed.** Let it own cadence and requirements while handing actual coding to a bound workspace.
- **State scope and acceptance in a delegation.** Especially when several Bots share one workspace, agree first on which files and directories not to touch.
- **Read the context when something is "waiting for you."** Approvals and extra information both shape what coding agent does next.
- **Acceptance looks at results, not status words.** Whether a requirement is done should rest on diffs, tests, and actual behavior.

## Boundaries

- **Parallel tasks can conflict.** The system does not automatically merge edits several Bots make to the same file; a person needs to set task boundaries or step in on conflict.
- **A status is not a guarantee of success.** Task records and boards only record the process; results still need verification and review.
- **External dependencies can break the chain.** Moving a workspace, losing permission, an unavailable model, or a long-unhandled approval can all leave work waiting or failed.
- **Not every kind of work suits delegation.** Tasks with vague goals, no checkable result, or no code involvement are often faster left in conversation.

Continue reading: [Super Agent: keeping assistants working](super-agent.md) · [coding agent: Completing engineering tasks in your workspace](coding-agent.md) · [Permissions, rules, and execution boundaries](coding-agent-security.md) · [Design Overview](design.md)
