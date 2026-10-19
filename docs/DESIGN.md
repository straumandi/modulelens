# ModuleLens design

## Direction and review

The owner requested visual mockups before choosing. Three were shown: light cobalt, graphite/lime, and navy/violet. Green was explicitly ruled out. The owner liked two directions; numbering was ambiguous, so the implementation preserves the two nongreen looks as switchable light cobalt and dark violet themes. The dark theme is the provisional default, pending review of the actual UI.

The same identity connects the app, CLI, repository banner, and project site: an original faceted lens mark, violet/cobalt focus accents, cyan resolved observations, and restrained pink unresolved observations. The mark is code-native SVG. Do not substitute generated mockup imagery for functional interface elements.

## First investigation

Select a literal import, choose only the relevant contexts, inspect the observed targets, then open the evidence behind the explanation. Keep raw traces secondary. Do not require an account, full-project analysis, or an application configuration change to inspect an existing result.

The local application and recorded website explorer look related but name their data source clearly. A recorded result never claims to be a live scan. The website cannot inspect visitor repositories.

## Layout

Desktop: import search/list, central comparison and explanation, evidence panel. At intermediate widths, evidence moves below the comparison. On narrow screens, imports form a compact scrollable list and the remaining content stacks. Code excerpts scroll within their own bounded panel.

Status is conveyed with text and icons, not color alone. Tool versions stay visible. The main explanation leads with a short sentence, followed by evidence and a separate next-step disclosure. Expected type/runtime differences should feel informative rather than alarming.

## Interaction and accessibility

Use semantic controls, visible focus, a skip link, keyboard-operable tabs, command/control K for import search, reduced-motion behavior, and explicit empty/error/busy/cancelled states. Dialogs use Radix focus management. JSON export previews options and excludes source excerpts/full trace by default.

The CLI starts with the selected import and contexts, then explains the observation and next step. Piped output and NO_COLOR remain plain; JSON is machine-readable. The README gives a working source-checkout path before the roadmap. The site leads with a recognizable import failure and a working recorded explorer, without fictional download counts or an unpublished npm command.

Text never goes below 12px. Use the rem type tokens in `packages/ui/styles.css` instead of pixel sizes (also in inline styles), and keep interactive targets at least 24×24 px. Without a stored choice, the theme follows the system preference.
