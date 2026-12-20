# Core issue review at Phase Ten

This is a snapshot of the 42 open issues at the start of the review. [GitHub](https://github.com/The-Angel-OS/angels-os/issues) tracks subsequent changes. Items below describe the next check or decision unless marked delivered or consolidated.

## Completed and consolidated work

- [#40](https://github.com/The-Angel-OS/angels-os/issues/40) • Ollama is available in `src/utilities/ai-gateway.ts`. The local routing suite covers the integration.
- [#33](https://github.com/The-Angel-OS/angels-os/issues/33) → [#80](https://github.com/The-Angel-OS/angels-os/issues/80) • One CRM backlog. Preserve activity history, custom fields, lead scoring and permission-checked MCP access.
- [#69](https://github.com/The-Angel-OS/angels-os/issues/69) • SidebarChat stores the panel state per portal and account. It includes a small-screen overlay, keyboard toggle, Escape and an unread indication. Verify the layout on a physical tablet when available.

## Next decisions

| Issues | What still needs attention |
| --- | --- |
| [#82](https://github.com/The-Angel-OS/angels-os/issues/82) | Use the launch checklist to track the child issues. Review the remaining release gates separately. |
| [#73](https://github.com/The-Angel-OS/angels-os/issues/73) | Design a repeatable isolated seed test. Never run a destructive reset on production. |
| [#78](https://github.com/The-Angel-OS/angels-os/issues/78) [#79](https://github.com/The-Angel-OS/angels-os/issues/79) [#81](https://github.com/The-Angel-OS/angels-os/issues/81) | Test switching tenants across the dashboard, check console visibility by role and inventory reusable components. |
| [#72](https://github.com/The-Angel-OS/angels-os/issues/72) | Spaces and Street Signs have labels. Check Leo’s active state and label future CRM destinations when they exist. |
| [#67](https://github.com/The-Angel-OS/angels-os/issues/67) [#68](https://github.com/The-Angel-OS/angels-os/issues/68) | Verify gallery sources and variant selection against real products. |
| [#80](https://github.com/The-Angel-OS/angels-os/issues/80) [#89](https://github.com/The-Angel-OS/angels-os/issues/89) [#98](https://github.com/The-Angel-OS/angels-os/issues/98) | Establish CRM ownership, connector permissions and campaign consent before sending mail. |
| [#107](https://github.com/The-Angel-OS/angels-os/issues/107) [#92](https://github.com/The-Angel-OS/angels-os/issues/92) [#99](https://github.com/The-Angel-OS/angels-os/issues/99) [#87](https://github.com/The-Angel-OS/angels-os/issues/87) [#88](https://github.com/The-Angel-OS/angels-os/issues/88) | Verify seller tax setup, maker tools, work order options, 3D preview and sentiment reporting independently. |
| [#110](https://github.com/The-Angel-OS/angels-os/issues/110) [#111](https://github.com/The-Angel-OS/angels-os/issues/111) [#112](https://github.com/The-Angel-OS/angels-os/issues/112) [#113](https://github.com/The-Angel-OS/angels-os/issues/113) [#114](https://github.com/The-Angel-OS/angels-os/issues/114) | Start with one repeatable photo-to-catalog test. Separate Android checkout, PDF retrieval, video and channel routing. Keep time-coded transcripts for future edits. |
| [#54](https://github.com/The-Angel-OS/angels-os/issues/54) [#4](https://github.com/The-Angel-OS/angels-os/issues/4) [#6](https://github.com/The-Angel-OS/angels-os/issues/6) [#35](https://github.com/The-Angel-OS/angels-os/issues/35) | Current settings describe space-wide applets. Check per-channel overrides, widget behavior and participation permissions. |
| [#55](https://github.com/The-Angel-OS/angels-os/issues/55) [#28](https://github.com/The-Angel-OS/angels-os/issues/28) | Trace availability through a booking, then test embedding it as a page block. |
| [#39](https://github.com/The-Angel-OS/angels-os/issues/39) [#3](https://github.com/The-Angel-OS/angels-os/issues/3) [#27](https://github.com/The-Angel-OS/angels-os/issues/27) | Check per-user model credentials, naming, and isolation across Guardian connections. |
| [#23](https://github.com/The-Angel-OS/angels-os/issues/23) [#24](https://github.com/The-Angel-OS/angels-os/issues/24) [#25](https://github.com/The-Angel-OS/angels-os/issues/25) | Verify the entire editorial flow and platform permissions. Keep external publishing behind explicit authorization. |
| [#36](https://github.com/The-Angel-OS/angels-os/issues/36) [#19](https://github.com/The-Angel-OS/angels-os/issues/19) | Audit accessible styles and recovery guidance for errors. |
| [#17](https://github.com/The-Angel-OS/angels-os/issues/17) [#16](https://github.com/The-Angel-OS/angels-os/issues/16) [#14](https://github.com/The-Angel-OS/angels-os/issues/14) | Test transaction attribution, federation admission and council membership separately. |
| [#8](https://github.com/The-Angel-OS/angels-os/issues/8) | Define trust and permission checks for external skills before enabling imports. |

## Pull requests

The commits from [#136](https://github.com/The-Angel-OS/angels-os/issues/136) through [#143](https://github.com/The-Angel-OS/angels-os/issues/143) reached main together. [#135](https://github.com/The-Angel-OS/angels-os/issues/135) closed separately. Core already prunes bot logs after one day. Its proposed search crawler allowlist did not ship.
