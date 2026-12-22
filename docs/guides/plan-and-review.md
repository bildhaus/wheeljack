---
title: Plan and reconcile
description: Turn project intent into autonomous execution, durable task reports, and safely reconciled worktree changes.
editUrl: https://github.com/bildhaus/wheeljack/edit/main/docs/guides/plan-and-review.md
---

:::note
The workflow improvements described here apply to wheeljack 0.1.14 and later.
:::

wheeljack keeps intent, execution, and proof attached to the same project. **Run**
is the operational view of the swarm; **Plan** is the durable task model; and
**Spec** keeps the PRD and TDD beside the work derived from them.

## Establish project documents

Plan can read and manage three project-level documents:

- **PRD:** the user-visible outcome, workflow, constraints, and acceptance criteria.
- **TDD:** architecture, boundaries, implementation strategy, and verification.
- **Plan:** implementation-ready tasks, relationships, and their current state.

You can create templates manually or ask a verified structured agent to propose
one document or a coherent bundle. Agent output is staged for review before it
overwrites project files. If files changed on disk during generation, wheeljack
surfaces the conflict instead of silently replacing newer content.

**Add starter tasks** inserts a small set of generic checklist cards without
deriving them from the PRD/TDD. Repeating the action does not add duplicate starter
cards. Edit these into complete task contracts or ask an agent for document-specific
proposals before assigning implementation work.

## Write a task contract

A ready task should state:

- the concrete outcome and relevant context;
- constraints and expected files;
- dependencies on other tasks;
- acceptance criteria; and
- exact verification commands or evidence.

Tasks without a complete contract can remain in backlog but should not be routed
as autonomous implementation work.

## Choose an execution lane

For Git repositories, wheeljack can create an isolated task worktree and record
its project-relative lane. This keeps concurrent agents from editing the same
checkout by default. Non-Git projects run in the shared project folder and are
marked as shared rather than pretending isolation exists.

:::caution
A worktree reduces filesystem overlap; it does not make two tasks logically
independent. Declare dependencies and avoid concurrent changes to shared
contracts, migrations, generated files, or release metadata.
:::

## Operate the swarm from Run

- **Run** shows active agents, current execution, reconciliation, and exceptions
  that actually need intervention.
- **Plan** organizes planned, running, reconciling, intervention, and completed
  task state. Its default list emphasizes outcomes rather than card shuffling;
  the status projection is available when you need it.
- **Spec** keeps PRD and TDD context close to the tasks derived from them.

Choose **Preview run** in **Run** or **Plan** to see occupied slots, which
tasks can start together, their preferred agents and fallback providers,
and why other tasks are waiting. Opening the preview starts no agents.

Pause **Autonomous pickup** to edit the preview. Changes save as you go.

- Set **New starts** to adjust concurrency. Running agents keep their slots.
- Choose a ready coding agent for a task, or select **Automatic** to restore
  the suggested specialist and scheduler defaults. A pinned agent won't
  silently switch providers if it becomes unavailable.
- **File overlap** compares declared paths across the next batch and work in
  progress. Choose **Run … after …** to add a hard dependency. This orders
  the tasks without changing file ownership. To undo it, edit the task's
  **Dependencies** in **Plan**.

Enable pickup when the order and assignments look right.

Pickup keeps working while the project is not on screen: with it enabled,
wheeljack starts eligible tasks as soon as the app opens, even if you open a
different project. Pause pickup in a project to stop new agents there. Safe
mode starts none.

Agent coordination requests—messages, child tasks, and handoffs—flow through the
configured autonomy policy and are recorded in history. Relationships are soft
by default, so they share context without serializing work. Mark a relationship
hard only when the downstream task truly cannot start first.

## Inspect and compare runs

Open **Run → Run history**. wheeljack groups overlapping task sessions in
the current project into one run. A session that starts after all workers
have stopped begins a new run. History comes from local session records
and retained Plan events, including archived tasks.

The timeline shows starts, handoffs, blockers, checks and exits. Under
**Tasks and agents**, inspect current activity and open a live pane or a
saved transcript. Declared files come from the agents. For a live Git task,
the drawer also checks the worktree every five seconds for uncommitted
changes, including untracked paths. These changes can include earlier edits.

Choose **Compare with** to compare outcomes, elapsed time and reported
input and output tokens by task. Elapsed time spans the first start through
the last exit or the present. Overlapping time counts once. **Partial**
means only some sessions reported tokens. Subscription sessions can report
tokens even when they have no API charges.

**Replay** steps through saved events locally. Pause and drag the slider to
inspect a step, or select **Latest** to return to the full timeline. Replay
never starts a provider or changes files.

To try another agent after a worker or local check fails, pause autonomous
pickup. On the latest attempt, choose **Rerun task**, select a ready agent,
then choose **Start rerun**. This starts a new provider session with the
current task contract, handoff and existing edits. It can consume provider
credits. The earlier transcript stays available. The agent choice applies
to this attempt only.

## Recover a stopped worker

When a scheduled worker fails or disconnects, wheeljack queues a retry in
the original pane. It validates the worktree and asks the provider to resume
the saved session. The worker receives the task contract, last handoff,
progress and recent local check results. Previous checks remain in task
history and cannot approve new work.

If the session can't resume or has unresolved prompts, wheeljack holds the
task for review. Check the prompt queue in **Inbox** and the worker in **Run**.
Use **Recover** to reconnect, or **Move to Ready** to release the assignment
for a fresh start. The worktree stays in place.

## Report and reconcile

Workers report their checks, evidence, risks, and outcome. wheeljack displays
these claims separately from the result of running the task's verification
command locally.

Open **Review evidence** to inspect the command and working directory, then
choose **Run verification**. The command runs in your local shell. You can
stop it or view its output. To let future tasks run the same command in this
project until restart, select the auto-run option before launching it.
Only enable this for trusted projects. A task can change what a script runs
even when the command stays the same.

For a Git task, the command must exit successfully on an unchanged worktree
snapshot. wheeljack checks the committed tree again before integration. If
the check fails, stops, or becomes stale, inspect the output, request a repair
or rerun the check. For tasks requiring human acceptance, approval applies
only to that verified run. A replacement commit needs a fresh check and approval.

The reconciler then advances the result:

- shared-checkout work requires a successful local check, or explicit human
  acceptance when there is no verification command. Shared tasks have no
  isolated Git snapshot.
- committed task-worktree changes are integrated idempotently into the opened
  project branch;
- uncommitted source changes or integration conflicts are returned to a worker
  for autonomous repair; and
- target-checkout changes, exhausted recovery, or explicit human-acceptance
  policy appear as an intervention instead of stalling the entire swarm.

Failed agents and temporary launch errors retry only their own task with bounded
backoff. Other eligible work continues to run.

After integration, wheeljack automatically removes the clean task worktree while
preserving its branch. If a lane is still dirty, it assigns the existing or a
fresh task agent to preserve valuable work and make the lane safe to remove.
Delete and archive requests use the same cleanup queue, so they do not require a
separate manual worktree step.

The **Git** utility panel lists registered worktrees, their branch, path, clean
or dirty state, and any linked Plan task. It also surfaces task lanes whose Git
registration is already missing; reconciling one only detaches stale Plan
metadata and leaves the unregistered filesystem path untouched.
