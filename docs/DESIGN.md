# ModuleLens design

## Direction and identity

The owner requested visual mockups before choosing a direction. Green was explicitly ruled out; light cobalt and dark violet remain the two supported themes. Without a stored choice, the interface follows the system preference. The current refresh brings the same design attention as RebuildLens and ResourceFitLens while keeping ModuleLens recognizable.

An original split-prism M joins a cobalt compiler facet to a violet runtime facet. The code-native SVG is shared by the inspector, site and favicon; the repository banner uses the same geometry. Use real interface elements and browser captures rather than generated mockup imagery. Native system typography avoids external font requests. All text stays at least 12px through rem-based type tokens.

## First investigation

Choose a literal import, compare only the relevant contexts, then inspect the evidence. The workspace names these three stages explicitly. Resolver cards keep the tool, version, status and target together; the selected card has a visible outline and an accessible pressed state. Status uses text and icons as well as color. The main explanation leads with a short finding, then its evidence and a separate next-step disclosure.

The desktop workspace has three panes: import search/list, comparison, evidence. At intermediate widths evidence moves below the comparison. On phones the import list is compact and bounded; result cards stack rather than squeeze paths into narrow columns. Long paths and native diagnostics wrap, while source excerpts scroll inside a focusable bounded region.

Expected declaration/runtime differences are informative rather than alarming. Missing, unavailable and unsupported observations stay explicit. No interface treatment can turn an approximation into an observed resolver result.

## Site and source preview

The exhibit is a real file with four imports. Choosing a line shows the recorded answers of TypeScript, Vite and Node side by side: parallel questions, not an execution pipeline. A tool that was not asked reads “Not checked”, never “Not found”. The page (`apps/site/src/Landing.tsx`) opens with one exhibit, then the working inspector, installation from the release archive, the setup for coding agents and the limits of the tool. Navigation, command blocks, questions and footer come from `apps/site/src/kit.tsx` and `kit.css`, which are identical in the three Lens repositories; change them in all three. Tokens and the exhibit belong to this repository (`site.css`).

Write for someone who has never seen the tool: say what it does and what the reader gets, in plain words. No slogans above headings, no decorative cards or fake windows, no counts or claims without a source. The install command names the version in `package.json`, so publish the site only after that release is public. `apps/site/public/og.png` is a 1200×630 capture of the page for link previews; renew it when the opening changes.

Copy buttons say when the clipboard is unavailable. The page explains that `--trust` loads project configuration and that a found file is not a working import. Publishing a release or the site requires a separate owner decision.

The README leads with the problem, a real comparison and a working setup path. Screenshots are actual browser captures of the current app and site. The CLI retains its concise import/context/finding/next-step structure; piped output and NO_COLOR remain plain and JSON stays machine-readable.

## Interaction, trust and accessibility

Use semantic controls, visible focus, a skip link, keyboard-operable tabs, command/control K for import search, reduced-motion behavior and explicit empty/error/busy/cancelled states. The finding's evidence action moves focus to the evidence heading. Dialogs retain Radix focus management. Keep interactive targets at least 24×24px and the creator link at least 44px high.

Project configuration and plugins can execute code, so live tooling remains behind explicit project trust. Resolution does not load application modules to discover targets. Source excerpts and full compiler traces remain excluded from JSON exports by default. A recorded result never claims to be a live scan.

The shared creator credit reads “Made with ♥ by Andreas Armanious” and links to the author's GitHub profile. Keep its GitHub symbol, solid red heart (#e11d2e in light, #ff3b3b in dark), brief motion and reduced-motion fallback consistent with the sister projects.

## Verification

Run browser journeys on the functional app and site, both themes and phone/tablet/desktop widths, with axe, keyboard interactions, the text floor, bounded overflow and actual screenshot review. Also verify search, context changes, expected package pairing, evidence and privacy-aware export. Build both production frontends and run the repository's required engineering gates. See [the redesign plan](plans/MODULELENS_REDESIGN.md) for this change's scope and verification record.
