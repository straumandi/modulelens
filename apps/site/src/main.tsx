import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleAlert,
  Code2,
  Copy,
  FileSearch,
  GitBranch,
  LockKeyhole,
  ScanLine,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { CreatorCredit } from '../../../packages/ui/CreatorCredit';
import { Inspector } from '../../../packages/ui/Inspector';
import { Button, Mark } from '../../../packages/ui/primitives';
import { contextNames, contextSymbols } from '../../../packages/ui/contexts';
import { ThemeButton, initTheme } from '../../../packages/ui/theme';
import { parseRecordedExamples } from '../../../packages/contracts';
import rawExamples from '../../../packages/contracts/demo.json';
import '../../../packages/ui/styles.css';
import './site.css';

initTheme();
const repo = 'https://github.com/straumandi/modulelens';
const setup = 'pnpm install --frozen-lockfile\npnpm build:web\ncargo run -- demo';
const examples = parseRecordedExamples(rawExamples);
const recordedStory = examples.reports.find(
  (r) =>
    r.importer === 'src/server.ts' && r.specifier === '@/lib/money' && r.observations.length === 3,
);
if (!recordedStory)
  throw new Error('Recorded alias comparison is missing. Regenerate the demo fixtures.');
const story = recordedStory;

function ResolutionStory() {
  return (
    <figure
      className="hero-example"
      aria-label="Recorded result: TypeScript and Vite resolve the alias, while direct Node ESM does not"
    >
      <div className="story-chrome">
        <span className="window-dots">
          <i />
          <i />
          <i />
        </span>
        <span>modulelens / resolution</span>
        <ScanLine size={15} />
      </div>
      <div className="story-body">
        <div className="example-caption">
          <span>ONE IMPORT · THREE INDEPENDENT CONTEXTS</span>
          <Code2 size={16} />
        </div>
        <div className="story-import">
          <span>IMPORT SPECIFIER</span>
          <code>{story.specifier}</code>
          <small>
            from{' '}
            <code>
              {story.importer}:{story.line}
            </code>
          </small>
        </div>
        <div className="hero-routes">
          {story.observations.map((o) => (
            <div
              className={
                'hero-route ' + (o.status === 'resolved' ? 'route-resolved' : 'route-unresolved')
              }
              key={o.context}
            >
              <span className={'route-tool ' + o.context}>{contextSymbols[o.context]}</span>
              <div>
                <strong>{contextNames[o.context]}</strong>
                <code>{o.target || 'No target found'}</code>
              </div>
              <span className="route-result">
                {o.status === 'resolved' ? <Check size={13} /> : <CircleAlert size={13} />}
                {o.status === 'resolved' ? 'Resolved' : 'Unresolved'}
              </span>
            </div>
          ))}
        </div>
        <div className="story-finding">
          <span>
            <GitBranch size={17} />
          </span>
          <div>
            <strong>{story.finding.title}</strong>
            <p>A compiler path mapping does not automatically configure Node.</p>
          </div>
        </div>
      </div>
      <figcaption>
        <span className="dot" /> Real recorded fixture
        <span>Resolution only · no modules loaded</span>
      </figcaption>
    </figure>
  );
}
function Site() {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'unavailable'>('idle');
  useEffect(() => {
    if (copyState !== 'copied') return;
    const timer = setTimeout(() => setCopyState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [copyState]);
  return (
    <div className="site" id="top">
      <a className="skip-link" href="#product">
        Skip to product
      </a>
      <header className="site-header">
        <a className="brand" href="#top">
          <Mark />
          <span>
            Module<span className="brand-lens">Lens</span>
          </span>
          <span className="site-preview">preview</span>
        </a>
        <nav aria-label="Main navigation">
          <a href="#product">Product</a>
          <a href="#how">How it works</a>
          <a href={`${repo}#readme`}>
            Docs <ArrowUpRight size={12} />
          </a>
        </nav>
        <div className="site-header-actions">
          <ThemeButton />
          <Button asChild size="small">
            <a href={repo}>
              GitHub <ArrowUpRight size={13} />
            </a>
          </Button>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="hero-columns">
            <div>
              <div className="hero-eyebrow">
                <span className="dot" /> FOLLOW AN IMPORT. FIND THE DISAGREEMENT.
              </div>
              <h1>
                One import.
                <br />
                <span>Three realities.</span>
              </h1>
              <p className="hero-copy">
                It works in your editor. It fails when you run it. Compare what TypeScript, Vite,
                and Node actually resolve, with the evidence beside the answer.
              </p>
              <div className="hero-actions">
                <Button asChild variant="primary">
                  <a href="#product">
                    Explore the inspector <ArrowRight size={16} />
                  </a>
                </Button>
                <Button asChild>
                  <a href="#start">
                    <Terminal size={16} /> Run locally
                  </a>
                </Button>
              </div>
              <div className="hero-footnotes">
                <span>
                  <LockKeyhole size={14} /> Local by design
                </span>
                <span>
                  <Code2 size={14} /> Real resolver APIs
                </span>
                <span>No account needed</span>
              </div>
            </div>
            <ResolutionStory />
          </div>
          <a href="#product" className="scroll-cue">
            <ArrowDown size={14} /> A shorter path from symptom to evidence.
          </a>
        </section>
        <div className="context-strip">
          <span>ASK THE TOOLS YOUR PROJECT ACTUALLY USES</span>
          {story.observations.map((o) => (
            <div key={o.context}>
              <span className={'context-icon ' + (o.context === 'typescript' ? 'ts' : '')}>
                {contextSymbols[o.context]}
              </span>
              <strong>{contextNames[o.context]}</strong>
              <code>{o.version}</code>
            </div>
          ))}
          <small>Versions from the recorded fixture. See the supported scope below.</small>
        </div>
        <section className="product-section" id="product">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE IMPORT INSPECTION WORKSPACE</span>
              <h2>
                The disagreement,
                <br />
                in context.
              </h2>
            </div>
            <p>
              Choose an import. Compare the relevant contexts.
              <br />
              Follow a finding to the observation behind it.
            </p>
          </div>
          <div className="product-frame">
            <div className="frame-bar">
              <span>
                <span className="frame-dots">
                  <i />
                  <i />
                  <i />
                </span>
                modulelens / recorded example
              </span>
              <span>
                <span className="dot" /> Interactive explorer
              </span>
            </div>
            <Inspector embedded />
          </div>
          <p className="product-disclosure">
            <ShieldCheck size={14} /> Real recorded fixture results. Live inspection runs in the
            local app; this site cannot access your repository.
          </p>
        </section>
        <section className="how-section" id="how">
          <div className="section-heading">
            <div>
              <span className="eyebrow">LESS CONFIG GUESSWORK</span>
              <h2>
                Follow the facts.
                <br />
                Keep your workflow.
              </h2>
            </div>
            <p>
              A focused investigation, from the import you already have
              <br />
              to an explanation you can inspect.
            </p>
          </div>
          <div className="feature-grid">
            {[
              {
                n: '01',
                Icon: Code2,
                title: 'Ask the actual tools.',
                body: 'Query the installed compiler, Vite client environment, and native Node resolver. Keep each version beside its answer, and watch the project to re-ask them after every change.',
              },
              {
                n: '02',
                Icon: FileSearch,
                title: 'Keep the evidence attached.',
                body: 'Open the mapping, configuration, or native diagnostic behind a result. Copy a useful summary or export a report you can review.',
              },
              {
                n: '03',
                Icon: ShieldCheck,
                title: 'Keep the context honest.',
                body: 'Declarations and runtime JavaScript can both be right. Exclude irrelevant contexts, and keep unsupported or unavailable results explicit.',
              },
            ].map(({ n, Icon, title, body }) => (
              <article key={n}>
                <div className="feature-top">
                  <Icon size={22} />
                  <span>{n}</span>
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="start-section" id="start">
          <div>
            <span className="eyebrow">YOUR MACHINE. YOUR PROJECT.</span>
            <h2>
              Bring your next
              <br />
              <em>import mystery.</em>
            </h2>
            <p>
              Download an archive or build the checkout, try the bundled example, or open a project
              you trust. Installed tooling and Vite configuration run only after project trust.
            </p>
            <div className="prerequisites">
              <span>Rust 1.99.1</span>
              <span>Node 22.16+</span>
              <span>pnpm 11.25.0</span>
            </div>
            <p className="source-preview-note">
              Archives for macOS (Apple Silicon) and Linux x64 need only Node on PATH.
            </p>
            <a className="text-link" href={`${repo}/releases/latest`}>
              Download the latest release <ArrowUpRight size={16} />
            </a>{' '}
            <a className="text-link" href={`${repo}#getting-started`}>
              Read the setup guide <ArrowUpRight size={14} />
            </a>
          </div>
          <div className="install-card">
            <div className="install-header">
              <span>
                <Terminal size={15} /> source checkout
              </span>
              <Button
                size="small"
                variant="ghost"
                aria-label={
                  copyState === 'copied' ? 'Copied setup commands' : 'Copy commands for setup'
                }
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(setup);
                    setCopyState('copied');
                  } catch {
                    setCopyState('unavailable');
                  }
                }}
              >
                {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
                {copyState === 'copied' ? 'Copied' : 'Copy commands'}
              </Button>
            </div>
            <pre role="region" tabIndex={0} aria-label="Setup commands">
              <span className="comment"># Open the real recorded fixture</span>
              {'\n'}
              <span>$ </span>pnpm install --frozen-lockfile{'\n'}
              <span>$ </span>pnpm build:web{'\n'}
              <span>$ </span>cargo run -- demo{'\n\n'}
              <span className="comment"># Or inspect a project you trust</span>
              {'\n'}
              <span>$ </span>cargo run -- open /path/to/project
            </pre>
            <p role="status">
              {copyState === 'unavailable'
                ? 'Clipboard unavailable. Select the visible commands to copy.'
                : 'Source and full compiler traces stay out of exports by default.'}
            </p>
          </div>
        </section>
        <section className="faq-section">
          <div>
            <span className="eyebrow">BEFORE YOU DIVE IN</span>
            <h2>
              Clear about
              <br />
              the boundaries.
            </h2>
          </div>
          <div className="faq-list">
            {[
              [
                'Does ModuleLens run my application?',
                'It does not load application modules to discover resolution targets. It does run installed tooling and Vite configuration, which can execute project/plugin code. The local UI asks you to trust the project first.',
              ],
              [
                'What is supported?',
                'It is tested with TypeScript 5.9, Vite 7 and 8 client development resolution, and native Node ESM/CommonJS resolution. Build, SSR, custom runtime loaders, and editor-observed state are not covered yet.',
              ],
              [
                'Is every different target a problem?',
                'No. Type declarations and runtime JavaScript commonly resolve to different files. ModuleLens preserves the observed targets and distinguishes supported expected cases from unresolved relevant contexts.',
              ],
              [
                'Can this website inspect my repository?',
                'No. This website contains recorded examples only. Local inspection requires the Rust application, a supported Node runtime, and your project’s installed tools.',
              ],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="closing-section">
          <span className="closing-mark">
            <ScanLine size={27} />
          </span>
          <h2>
            Your import has a story.
            <br />
            Follow it.
          </h2>
          <Button asChild variant="primary">
            <a href="#product">
              Start with one import <ArrowRight size={16} />
            </a>
          </Button>
          <span className="eyebrow">ACTUAL TOOLS. INSPECTABLE ANSWERS.</span>
        </section>
      </main>
      <footer className="site-footer">
        <a className="brand" href="#top">
          <Mark small />
          <span>
            Module<span className="brand-lens">Lens</span>
          </span>
        </a>
        <CreatorCredit />
        <a href={repo}>
          Source on GitHub <ArrowUpRight size={14} />
        </a>
      </footer>
    </div>
  );
}
const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <Site />
    </QueryClientProvider>
  </React.StrictMode>,
);
