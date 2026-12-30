# Experimental macOS background workflow

The desktop renderer can request one to four steps in a single visible background window. One native confirmation shows the app identifier, PID, window number, input text, control identifiers, titles and expected result. Return to the original foreground app within ten seconds. Keep the target window open on the shared display.

This developer API requires active full-display control, local Accessibility reading and an idle session. Guide only, dry run, denied app policies and paused capture block execution. The user can keep typing and moving the pointer in the foreground. The workflow checks foreground identity and samples focus across steps. A focus switch or Esc between samples can go undetected.

## Example

The following request uses the controls in the disposable AppKit fixture. Use the live PID and numeric window ID from the target's ready message. Run only from the trusted desktop renderer.

```js
const result = await window.sky.call('macBackground', {
  action: 'workflow',
  request: {
    pid, windowId, bundleId: 'org.valenteam.open-skydive.mac-bg-target',
    steps: [
      { operation: 'fill', nativeId: 'bg.target.field', text: '周五计划 🚀' },
      { operation: 'toggle', nativeId: 'bg.sync.checkbox', title: 'Enable background sync', desired: true },
      {
        operation: 'press', nativeId: 'bg.increment.button', title: 'Increment counter',
        verifyId: 'bg.counter.label', expected: 'count=1',
      },
    ],
  },
})
```

Use Stop or call `window.sky.call('macBackground', { action: 'stopWorkflow' })` to cancel. Stopping does not undo completed edits.

All controls must exist before the first write. Each step requires a distinct AXIdentifier. A fill accepts an empty writable plain AXTextField and up to 200 UTF-16 code units on one line. A checkbox already in its desired state counts as complete without a press. An optional final button requires an independent AXStaticText value that changes to the expected string. Choose a reversible action and inspect the title before approving. A label change alone cannot establish file persistence.

The runner checks previous effects again before each new action. Accessibility checks and writes are separate calls, so an edit racing the last check can still be overwritten. Use disposable data for experiments. There is no clipboard, global input injection, document write, foreground fallback or action retry.

Results include the number of verified steps (`completed`) and dispatched actions (`attempts`). An unconfirmed dispatch returns `unknown`. Inspect the target before starting a new workflow. The desktop bridge can reject invalid requests or declined approvals before the runner starts.

## Verification

```sh
node --test tests/mac-bg.test.mjs
SKYDIVE_MAC_WORKFLOW_LIVE=1 node --test tests/mac-background-workflow.test.mjs
```

The second command needs macOS, Swift and Accessibility access. Keep another app in front. It creates a disposable background window for each case. It exercises the runner directly with a fixture-only policy, without opening an approval dialog.

- Normal run fills the field, checks the box and increments the counter once.
- A simulated edit after checking the box survives. The counter stays at zero.
- Suppressing the label update leaves the outcome unknown. The counter still increments exactly once.

### Native approval and cancellation

Run the opt-in approval test from an interactive macOS session with Accessibility access and Swift installed. Keep the same app and field focused and avoid Esc during the test.

```sh
SKYDIVE_MAC_APPROVAL_LIVE=1 node --test tests/mac-approval.test.mjs
```

A temporary Electron profile loads the desktop preload in a sandboxed renderer. The test uses real IPC, the shared approval controller, native confirmation sheets and a disposable AppKit form. The driver clicks only the sheet attached to its own test window. The test host supplies the desktop authorization, policy revision and window scope. It simulates waiting for the original foreground app and requests cancellation through the renderer immediately after the first native write.

| Case | Expected result |
| --- | --- |
| Cancel the prompt | No action |
| Stop with approval pending | Duplicate request refused, sheet closed, no action |
| Change policy before Allow | Approval invalidated, no action |
| Stop while waiting for foreground return | No action |
| Stop immediately after filling | One write, outcome unknown, no toggle or button press |
| Allow once | Three verified steps, counter advances once |

The test reads the form while approval is pending and checks again after each result. A timed-out AXPress reply can still correspond to a completed action. The runner checks the requested effect without retrying.
