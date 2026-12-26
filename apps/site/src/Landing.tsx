import { useState, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { version } from '../../../package.json';
import { Button, Mark } from '../../../packages/ui/primitives';
import { ThemeButton } from '../../../packages/ui/theme';
import { parseRecordedExamples } from '../../../packages/contracts';
import rawExamples from '../../../packages/contracts/demo.json';
import { AgentSetup, Answers, Code, InstallCode, InstallNotes, SiteFooter } from './kit';

const repository = 'https://github.com/straumandi/modulelens';
const examples = parseRecordedExamples(rawExamples);
const reports = examples.reports
  .filter((r) => r.importer === 'src/server.ts' && r.observations.length === 3)
  .sort((a, b) => a.line - b.line);
const alias = reports.find((r) => r.specifier === '@/lib/money');
if (!alias) throw new Error('Recorded alias comparison is missing. Regenerate the demo fixtures.');
const asked = alias;

const tools = { typescript: 'TypeScript', vite: 'Vite', node: 'Node' } as const;
const verdicts: Record<string, string> = {
  resolved: 'Found',
  unresolved: 'Not found',
  not_applicable: 'Not checked',
};

type Report = (typeof reports)[number];

/** The import line as written, with the part that every tool has to look up in bold. */
function ImportLine({ report }: { report: Report }) {
  const text = report.source.find((s) => s.line === report.line)?.text ?? report.specifier;
  const at = text.indexOf(report.specifier);
  return (
    <span>
      {text.slice(0, at)}
      <b>{report.specifier}</b>
      {text.slice(at + report.specifier.length)}
    </span>
  );
}

function ThreeAnswers() {
  const [selected, setSelected] = useState(asked);
  return (
    <figure className="answers" aria-label="Four imports and where three tools look for them">
      <div className="answers-file">
        <div>
          <h2>
            <code>{asked.importer}</code>
          </h2>
          <ul className="answers-imports">
            {reports.map((report) => (
              <li key={report.id}>
                <button
                  type="button"
                  aria-pressed={report === selected}
                  onClick={() => setSelected(report)}
                >
                  <span aria-hidden="true">{report.line}</span>
                  <ImportLine report={report} />
                </button>
              </li>
            ))}
          </ul>
          <p className="answers-hint">
            Choose a line to see where each tool looks. These are real answers, recorded from the
            example project in the download.
          </p>
        </div>
        <div aria-live="polite">
          <h2>
            Where is <code>{selected.specifier}</code>?
          </h2>
          <ul className="answers-tools">
            {selected.observations.map((o) => (
              <li key={o.context} className={'is-' + o.status}>
                <strong>
                  {tools[o.context]} <small>{o.version.replace(/^v/, '')}</small>
                </strong>
                <p>
                  <span>{verdicts[o.status] ?? 'Not available'}</span>{' '}
                  {o.target && <code>{o.target}</code>}
                </p>
              </li>
            ))}
          </ul>
          <div className="answers-finding">
            <strong>{selected.finding.title}</strong>
            <p>{selected.finding.nextStep}</p>
          </div>
        </div>
      </div>
    </figure>
  );
}

const answer = `{
  "file": "${asked.importer}",
  "import": "${asked.specifier}",
  "line": ${asked.line},
  "rule": "${asked.finding.ruleId}",
  "title": "${asked.finding.title}",
  "resolvers": [
${asked.observations
  .map(
    ({ context, status, target }) =>
      `    { "context": "${context}", "status": "${status}"${target ? `, "target": "${target}"` : ''} }`,
  )
  .join(',\n')}
  ]
}`;

function Brand({ small = false }: { small?: boolean }) {
  return (
    <a className="brand" href="#top">
      <Mark small={small} />
      <span>
        Module<span className="brand-lens">Lens</span>
      </span>
      {!small && <span className="site-preview">preview</span>}
    </a>
  );
}

export function Landing({ children }: { children: ReactNode }) {
  return (
    <div className="site" id="top">
      <a className="skip-link" href="#explorer">
        Skip to explorer
      </a>
      <nav className="s-wrap s-nav" aria-label="Main navigation">
        <Brand />
        <a className="s-optional" href="#explorer">
          Try it
        </a>
        <a href="#install">Install</a>
        <a className="s-optional" href="#agents">
          AI agents
        </a>
        <a href={repository}>GitHub</a>
        <ThemeButton />
      </nav>
      <main>
        <section className="s-wrap s-hero">
          <div className="s-hero-text">
            <h1>
              One import. <span>Three realities.</span>
            </h1>
            <div>
              <p className="s-lead">
                An import can work in your editor and fail when you run it. ModuleLens asks your
                project’s own TypeScript, Vite and Node where the import goes, and shows the setting
                behind each answer.
              </p>
              <div className="s-actions">
                <Button asChild variant="primary">
                  <a href="#install">Install ModuleLens</a>
                </Button>
                <Button asChild>
                  <a href="#explorer">
                    Try it in the browser <ArrowRight size={17} />
                  </a>
                </Button>
              </div>
              <p className="s-terms">
                Free and open source. Runs on your computer, without an account.
              </p>
            </div>
          </div>
          <ThreeAnswers />
        </section>

        <section id="explorer" className="s-section s-tint">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Look into the whole project</h2>
              <p>
                This is the real inspector with the recorded example project. Pick an import to see
                the evidence behind each answer. This website has no access to your repository.
              </p>
            </div>
            <div className="s-bleed product-frame">{children}</div>
          </div>
        </section>

        <section id="install" className="s-section">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Check your own imports</h2>
            </div>
            <div className="s-split">
              <h3>1. Install it</h3>
              <InstallCode product="modulelens" version={version} />
              <InstallNotes product="modulelens">
                <p>
                  You need Node 22 or newer, also for the downloads, because Node is one of the
                  tools that gets asked.{' '}
                  <a className="s-link" href={`${repository}/blob/main/docs/RESOLVER_SUPPORT.md`}>
                    Tested versions
                  </a>
                </p>
              </InstallNotes>
            </div>
            <div className="s-split">
              <h3>2. Open your project, or ask about one import</h3>
              <Code
                name="Project commands"
                snippets={[
                  {
                    label: 'In your project',
                    code: [
                      'modulelens open .  # asks for your trust first',
                      '',
                      "modulelens explain --file src/server.ts --import '@/lib/money' --trust",
                    ].join('\n'),
                  },
                ]}
              />
              <div className="s-notes">
                <p>
                  ModuleLens never loads the imported module. It does load your TypeScript and Vite
                  configuration, and that is code. <code>--trust</code> says that you would run this
                  project anyway.
                </p>
                <p>
                  In CI, <code>explain</code> fails the job when an import has a problem.{' '}
                  <a className="s-link" href={`${repository}/blob/main/README.md`}>
                    All commands
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="agents" className="s-section s-tint">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Let your coding agent ask</h2>
              <p>
                ModuleLens is also an MCP server. Your agent can look up where an import goes
                instead of guessing from the configuration.
              </p>
            </div>
            <div className="s-split s-ask">
              <div className="s-exchange">
                <blockquote>“Why can’t Node find @/lib/money?”</blockquote>
                <Code
                  name="Example answer"
                  snippets={[{ label: 'What the agent gets back (excerpt)', code: answer }]}
                />
              </div>
              <div className="s-notes">
                <AgentSetup product="modulelens" trust />
                <p>
                  Run this in your repository. <code>--trust</code> lets the agent load this
                  project’s TypeScript and Vite configuration, so use it only for code you trust.
                  The agent can’t read files outside the project.{' '}
                  <a className="s-link" href={`${repository}/blob/main/docs/MCP.md`}>
                    MCP guide
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="s-section">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Good to know before you start</h2>
            </div>
            <Answers
              items={[
                [
                  'Which projects does it work with?',
                  'Projects with TypeScript 5.9, 6.0 or 7.1, and with Vite 7.3, 8.3 or 8.4 if you use it. Node is checked for both import and require. Production builds, server-side rendering in Vite and test runners are not covered yet.',
                ],
                [
                  'Is every difference a problem?',
                  'No. TypeScript often picks a type file where Node picks the JavaScript next to it, and both are right. ModuleLens knows this case and says so. If your code only runs in the browser, leave Node out of the comparison.',
                ],
                [
                  'Does “found” mean the import works?',
                  'It means the tool found a file. ModuleLens doesn’t load the file, so a missing export or an error inside it can still make the import fail.',
                ],
                [
                  'What leaves my computer?',
                  'ModuleLens sends nothing. Reports contain file names, import texts and messages from the tools, so read one before you share it. A coding agent sends the answers it reads to its model provider.',
                ],
              ]}
            />
          </div>
        </section>
      </main>
      <SiteFooter product="modulelens" brand={<Brand small />} />
    </div>
  );
}
