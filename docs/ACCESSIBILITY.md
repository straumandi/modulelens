# Accessibility review record

Automated checks (axe, WCAG 2.0/2.1/2.2 A and AA tags) run on the app and site in both themes, the export dialog, saved reports, the watch states and the empty project state as part of `pnpm check:ui`. Automated checks cannot certify accessibility; this record describes the manual pass that accompanies them.

## Manual pass — 26 October 2026, macOS 15, Chromium (Playwright 1.64.1)

| Area                | What was checked                                                                                                                                                                           | Result                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Keyboard only       | Skip link, ⌘/Ctrl+K search, choosing an import, scope buttons, Re-run/Cancel, evidence tabs (arrow keys, Home/End), Export and Help dialogs, Open report                                   | Complete without a pointer. Automated in `keyboard only: …`                                      |
| Focus restoration   | Closing Export and Help with Escape returns focus to the button that opened them; cancelling an analysis returns focus to Re-run; Inspect the evidence moves focus to the Evidence heading | Fixed in this change for the dialogs (previously focus fell back to the page)                    |
| Announcements       | Toasts, watch status, discovery and cancelled states use polite `status` regions; errors use `alert`                                                                                       | Verified in the accessibility tree; the toast region stays mounted so new messages are announced |
| Zoom and reflow     | 320 CSS px (equivalent to 400 % zoom at 1280 px) on app and site; export dialog stays within the viewport                                                                                  | Fixed in this change: the creator credit pill overflowed the site at 320 px                      |
| Reduced motion      | `prefers-reduced-motion: reduce` disables smooth scrolling and decorative animation; only loading spinners rotate                                                                          | Automated                                                                                        |
| Long identifiers    | 400-character importer paths and specifiers wrap without horizontal page scroll                                                                                                            | Visual baseline `long-identifiers-dark`                                                          |
| Contrast and themes | Both themes pass axe colour-contrast on every audited view                                                                                                                                 | Automated                                                                                        |

## Update — 24 December 2026, inspector redesign

The imports are now one list with one tab stop, arrow keys, Home and End. There are no evidence tabs; each tool's evidence opens in place. The signs in the list have a text for screen readers. On narrow screens the list and the answer take turns; focus moves to the answer and back to the chosen import. The browser tests cover this, and axe passes on every audited view in both themes. The rows about evidence tabs, scope buttons and Inspect the evidence above describe the earlier layout.

**Not done:** a pass with VoiceOver, NVDA or JAWS. Screen-reader output was inferred from roles and names in the accessibility tree, not heard. Windows High Contrast / forced-colours mode was not checked. These remain release follow-ups.
