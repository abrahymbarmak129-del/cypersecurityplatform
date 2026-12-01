# Project memory

## Product intent & audience

- **CyberLab**: educational cybersecurity platform/simulator built in React (Vite).
- Teaches attack/defense concepts through interactive hardware simulation (LED, buzzer, LCD) and event logs.
- Bilingual: Arabic (default/RTL) and English with runtime language switching; all UI strings go through a translation dictionary.
- Live hardware integration with ESP32 microcontrollers for real sensor telemetry alongside educational simulated/mock data.

## Brand personality & voice

- Technical but accessible; educational tone.
- UI labels concise and status-oriented (e.g., "Connected (Serial)", "breach", "normal").
- Explanations kept brief; summaries in Arabic when the user writes Arabic.

## Visual design & UX direction

- Dark theme: `slate-900/80` panels, `slate-700` borders, `slate-800/80` cards; light `slate-100`/`slate-400` text.
- Accent semantics: emerald = connected/success, rose = error/disconnect/alert, sky = HTTP source.
- Rounded surfaces (`rounded-xl`, `rounded-lg`), compact spacing, small text (`text-xs`, `text-sm`), `font-mono` for numeric/pin values.
- Status dots (`h-3 w-3 rounded-full`) for connection state; pulsing/flashing red for active alerts.
- Grid layouts for telemetry tiles; scrollable event log for last N entries.
- RTL-aware layout for Arabic; mirrors correctly on language switch.

## Decisions, constraints & rationale

- Stack locked to template defaults: JSX + Tailwind, React hooks, Lucide React icons, `@/` path alias → `src/`. No extra UI/icon packages.
- ESP32 telemetry shape: `{"sensor":"34","sensorValue":number,"alertTriggered":boolean}`. Backward-compatible with older `{sensor:number, alert:boolean}` payloads.
- Web Serial API at 115200 baud; Chrome/Edge required. Serial lines parsed as newline-delimited JSON with a buffering loop.
- Fallbacks coexist: live serial, HTTP polling (configurable endpoint, ~1.5s interval, `cache:"no-store"`), and auto-generated mock data when no device connected — panel never idle.
- `alertTriggered:true` writes a warning to the event log and puts the simulator into "breach" state, driving LED/buzzer/LCD without breaking educational mode.
- Telemetry component keeps its own internal state (`connected`, `latest`, `errorMsg`) and cleans up serial port/reader on unmount.

## Open questions & assumptions

- HTTP endpoint URL is optional/user-supplied; no fixed backend assumed.
- ESP32 firmware expected to emit one JSON object per line over serial at 115200 baud.
- Browser support limited to Chromium-based browsers for Web Serial; other browsers show a guidance error.
- Exact integration points (which page hosts the telemetry panel) inferred as the attack-simulator page; confirm if other pages need it.
- No persistent storage of telemetry history beyond the in-memory scroll buffer (last ~8 readings).