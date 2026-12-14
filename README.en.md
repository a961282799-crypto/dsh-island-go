# dsh-island-go · Island for DSH Go

The [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) "dynamic island" as a **native plugin for DSH Go** (the Android app).

## 0.2.1: adapted to the new DSH Go

Target environment: app 1.9.0 · engine 0.3.0-rc.1 · bridge `dsh-go-bridge` 0.4.0. Four changes since 0.1.2:

1. **It would not install any more.** 0.1.2 declared `engines.dsh` up to `<0.3.0-0`, so a 0.3 engine skipped the plugin outright (`skipping profile bundle "dsh-island-go"` in the diagnostics log). Both lines are covered now: `>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-alpha.1 <0.4.0-0`.
2. **Context pressure reads the owning service.** 0.3 uses `tokenMeter.contextPressure(session)`; `sessionProjections.stateOf(session, 'contextPressure')` is deprecated and is only kept as a fallback for hosts without a token meter.
3. **Crash / restart closers.** 0.3 appends `turn/end { kind: 'interrupted' }` to turns it has to close after a restart; those now count as "paused" instead of an error.
4. **One more entry point.** The panel also declares `chat.panel`, so it opens from the plugin chip above the composer; older apps ignore that placement.

Restart the engine once from the app's Engine page after installing or updating.

The desktop plugin [`dsh-island`](https://github.com/a961282799-crypto/dsh-island) draws an always-on-top Electron window. An app cannot host a cross-app floating window, so this package draws nothing: it feeds the same engine-side data into the app's native slots.

| Slot | Where | What |
| --- | --- | --- |
| `composer.strip` | one line above the composer (≤ 24 chars) | `Thinking · Context 38% · ¥0.42`, idle: `Idle · Today ¥1.20` |
| `panels` | chat details › Plugins, All features, the plugin chip above the composer (`chat.panel`) | state, context progress, 7-day token bars, today's tokens / output / cache hits / turns, tokens and cost per model |
| `turn.note` | end of each turn's footnote | that turn's estimated cost, e.g. `¥0.02` |

"Copy summary" on the panel puts the same numbers on the clipboard as plain text.

## Relationship to the desktop plugin

Both packages are independent and can be installed together:

|  | `dsh-island` (desktop) | `dsh-island-go` (this) |
| --- | --- | --- |
| Platform | Windows desktop + Electron runtime | DSH Go app (on-device engine) |
| Form | floating window, tray, motion | status strip + panel + turn note |
| Approvals / questions / stop / chat | yes | no — the app does not let plugins answer approvals or change turn semantics |
| Dependencies | needs Electron | zero dependencies, no build step |

## Install

In the app's Terminal (on-device engine shell):

```sh
dsh plugin --profile web add dsh-island-go
```

Or search「灵动岛 / Island」in `Settings › Plugins › Marketplace` and install 0.2.1 or newer (0.1.x is refused by a 0.3 engine).

Install from a local directory (a link, handy while editing):

```sh
dsh plugin --profile web add "$PWD"   # run inside the repo
```

Restart the engine once from the app's Engine page so the running engine picks it up; later edits to `lib/` also need an engine restart, while manifest (`package.json`) changes are re-read automatically.

Remote hosts (SSH / relay) have no dsh-go bridge: there the ledger still accumulates, but the strip and panel do not appear.

## Data and privacy

- Reads the engine's own session events: state, plan progress, context window and token counts, model names.
- Ledger lives in `$DSH_HOME/dsh-island-go/usage.json` (default `~/.dsh/dsh-island-go/usage.json`): turns, models, times, tokens and estimated cost, kept 35 days, **no conversation text**.
- No credentials, no network calls, no listening ports.
- Cost is estimated per call from [DeepSeek's official prices](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) (checked 2026-11-22); the bill is authoritative.

## Pricing coverage

| Model | Price source |
| --- | --- |
| `deepseek-flash`, `deepseek-v4-pro` (and the old alias `deepseek-v4-flash`) | Built-in official DeepSeek prices, with peak / off-peak periods |
| Anything else (MIMO, KIMI, MiniMax, GLM, Qwen, other custom providers) | Read at runtime from the model catalog shipped with the engine (`@earendil-works/pi-ai` provider data), converted with `USD / 1M tokens x 7.2` to CNY. Zero-priced subscription plans are skipped rather than treated as free |
| Not found | Shown as "unpriced": tokens are still counted, the cost is left blank |

Override anything in `$DSH_HOME/dsh-island-go/prices.json` (CNY per 1M tokens, highest priority; flat `input` / `output` / `cacheRead`, or `peak` / `offPeak` for time-of-day pricing). Restart the engine to apply; turns that were previously unpriced are repriced on startup.

## Compatibility

Written against the native plugin protocol v1 (`dshGo` in `package.json`, `ctx.dshGo`, the view component catalogue). `engines.dsh` covers both engine lines:

- 0.2: `r15-dsh0.2.2-rc.1` (the engine bundled with app 1.1.x); context pressure via `sessionProjections`.
- 0.3: `r16-dsh0.3.0-rc.1` (app 1.9.0, bridge `dsh-go-bridge` 0.4.0); context pressure via `tokenMeter.contextPressure`.

Verified on a device against a separate 0.3.0-rc.1 engine: the version gate passes (`dsh --dump-config` no longer skips the plugin), the plugin mounts with `state: ok`, `/dsh-go/v1/contributions`, `/dsh-go/v1/views` (panel view and data) and the panel's "Copy summary" `invoke` all answer correctly, and the engine log shows no plugin errors. The bundled `check.mjs --load` and all 50 unit tests pass as well. The strip and turn note are delivered over the WebSocket stream; look at them in the app after restarting the engine. Please file an [issue](https://github.com/a961282799-crypto/dsh-island-go/issues) if something looks off.

## License

MIT. `state.js` / `usage.js` / `pricing.js` are shared with the desktop plugin.
