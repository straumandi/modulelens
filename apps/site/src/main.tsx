import { CreatorCredit } from '../../../packages/ui/CreatorCredit';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Braces,
  Check,
  Code2,
  Copy,
  FileSearch,
  GitBranch,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { Inspector } from '../../../packages/ui/Inspector';
import { Button, Mark } from '../../../packages/ui/primitives';
import { ThemeButton, initTheme } from '../../../packages/ui/theme';
import '../../../packages/ui/styles.css';
import './site.css';
initTheme();
const repo = 'https://github.com/straumandi/modulelens';
function Site() {
  const [copied, setCopied] = useState(false);
  return (
    <div id="top" className="site">
      <a className="skip-link" href="#product">
        Skip to product
      </a>
      <header className="site-header">
        <a className="brand" href="#top">
          <Mark />
          <span>ModuleLens</span>
        </a>
        <nav aria-label="Main navigation">
          <a href="#product">Product</a>
          <a href="#how">How it works</a>
          <a href={`${repo}#readme`}>
            Docs <ArrowUpRight size={11} />
          </a>
        </nav>
        <div className="site-header-actions">
          <ThemeButton />
          <Button asChild size="small">
            <a href={repo}>
              <GitBranch size={14} />
              GitHub <ArrowUpRight size={11} />
            </a>
          </Button>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="hero-grid-lines" aria-hidden="true" />
          <div className="hero-eyebrow">
            <span className="dot" />A local developer tool · v0.1 preview
          </div>
          <div className="hero-columns">
            <div>
              <h1>
                One import.
                <br />
                <span>Three realities.</span>
              </h1>
              <p className="hero-copy">
                It works in your editor. It fails when you run it.
                <br />
                Follow the import through TypeScript, Vite, and Node.
                <br />
                Find the disagreement—with the evidence attached.
              </p>
              <div className="hero-actions">
                <Button asChild variant="primary">
                  <a href="#product">
                    Explore the inspector <ArrowRight size={15} />
                  </a>
                </Button>
                <Button asChild>
                  <a href="#start">
                    <Terminal size={15} />
                    Run locally
                  </a>
                </Button>
              </div>
              <div className="hero-footnotes">
                <span>
                  <ShieldCheck size={13} />
                  No source uploads
                </span>
                <span>
                  <Code2 size={13} />
                  Real resolver APIs
                </span>
                <span>MIT licensed</span>
              </div>
            </div>
            <div className="hero-example" aria-label="Example resolution disagreement">
              <div className="example-caption">
                <span className="eyebrow">Same import. Different answers.</span>
                <Braces size={18} />
              </div>
              <code className="hero-import">@/lib/money</code>
              <div className="hero-route">
                <span className="route-tool">TS</span>
                <div>
                  <strong>TypeScript</strong>
                  <code>src/lib/money.ts</code>
                </div>
                <span className="route-result">
                  Resolved <Check size={12} />
                </span>
              </div>
              <div className="hero-route">
                <span className="route-tool">V</span>
                <div>
                  <strong>Vite · client</strong>
                  <code>src/lib/money.ts</code>
                </div>
                <span className="route-result">
                  Resolved <Check size={12} />
                </span>
              </div>
              <div className="hero-route route-unresolved">
                <span className="route-tool">N</span>
                <div>
                  <strong>Node · ESM</strong>
                  <code>No target found</code>
                </div>
                <span className="route-result">Unresolved</span>
              </div>
              <p>
                Example from the bundled fixture.
                <br />
                Compiler aliases don’t automatically configure Node.
              </p>
            </div>
          </div>
          <a href="#product" className="scroll-cue">
            <ArrowDown size={13} />
            Less guessing. More evidence.
          </a>
        </section>
        <section className="product-section" id="product">
          <div className="section-heading">
            <div>
              <span className="eyebrow">01 / The inspector</span>
              <h2>
                The disagreement,
                <br />
                in plain sight.
              </h2>
            </div>
            <p>
              Pick an import. Compare the relevant contexts.
              <br />
              Go from a symptom to something you can inspect.
            </p>
          </div>
          <div className="product-frame">
            <div className="frame-bar">
              <div className="frame-dots">
                <i />
                <i />
                <i />
              </div>
              <span>modulelens / recorded example</span>
              <span className="mono">interactive ↓</span>
            </div>
            <Inspector embedded />
          </div>
          <p className="product-disclosure">
            <ShieldCheck size={13} />
            The explorer uses real recorded fixture results. Your files stay on your machine; live
            analysis runs in the local app.
          </p>
        </section>
        <section className="how-section" id="how">
          <div className="section-heading">
            <div>
              <span className="eyebrow">02 / A shorter investigation</span>
              <h2>
                Follow the facts.
                <br />
                Keep your workflow.
              </h2>
            </div>
            <p>
              A focused tool for one frustrating question.
              <br />
              No dashboard setup. No account. No automatic fixes.
            </p>
          </div>
          <div className="feature-grid">
            <article>
              <span className="feature-number">01</span>
              <Code2 />
              <h3>Ask the actual tools.</h3>
              <p>
                Query the project’s compiler, Vite client environment, and native Node resolver.
                Keep the version and context with the answer.
              </p>
            </article>
            <article>
              <span className="feature-number">02</span>
              <FileSearch />
              <h3>Show the evidence.</h3>
              <p>
                Follow a result to its mapping, configuration, or native diagnostic. An explanation
                should have something behind it.
              </p>
            </article>
            <article>
              <span className="feature-number">03</span>
              <ShieldCheck />
              <h3>Know the boundary.</h3>
              <p>
                A declaration file and a JavaScript file can both be right. An irrelevant runtime
                can be excluded. Unknown stays unknown.
              </p>
            </article>
          </div>
        </section>
        <section className="start-section" id="start">
          <div>
            <span className="eyebrow">03 / Source preview</span>
            <h2>
              Your next import mystery
              <br />
              has a starting point.
            </h2>
            <p>
              Build the checkout and try the bundled example,
              <br />
              or point ModuleLens at a project you trust.
            </p>
            <div className="prerequisites">
              <span>Rust stable</span>
              <span>Node 22.16+</span>
              <span>pnpm</span>
            </div>
            <a className="text-link" href={`${repo}#getting-started`}>
              Read the full setup guide <ArrowUpRight size={13} />
            </a>
          </div>
          <div className="install-card">
            <div className="install-header">
              <span>
                <Terminal size={14} />
                From a source checkout
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Copy setup commands"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      'pnpm install\npnpm build:web\ncargo run -- demo',
                    );
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2500);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </Button>
            </div>
            <pre role="region" tabIndex={0} aria-label="Setup commands">
              <span className="comment"># Install and build the browser UI</span>
              {'\n'}pnpm install{'\n'}pnpm build:web{'\n\n'}
              <span className="comment"># Explore the real example locally</span>
              {'\n'}cargo run -- demo{'\n\n'}
              <span className="comment"># Or inspect your own project</span>
              {'\n'}cargo run -- open /path/to/project
            </pre>
            <p>No npm release yet. This is an early source preview.</p>
          </div>
        </section>
        <section className="faq-section">
          <div>
            <span className="eyebrow">A few clear boundaries</span>
            <h2>Useful starts with honest.</h2>
          </div>
          <div className="faq-list">
            <details>
              <summary>Does ModuleLens run my application?</summary>
              <p>
                It does not load application modules to discover their resolution target. It does
                run installed tooling and Vite configuration, which can execute project/plugin code.
                The local UI asks you to trust the project first.
              </p>
            </details>
            <details>
              <summary>What is supported in this preview?</summary>
              <p>
                The fixture is tested with TypeScript 5.9, Vite 7 client development resolution, and
                native Node ESM/CommonJS resolution. Build, SSR, custom runtime loaders, and
                editor-observed state are not covered yet.
              </p>
            </details>
            <details>
              <summary>Is every different target a problem?</summary>
              <p>
                No. Type declarations and runtime JavaScript commonly resolve to different files.
                ModuleLens preserves the observed targets and distinguishes the supported expected
                cases from unresolved relevant contexts.
              </p>
            </details>
            <details>
              <summary>Can this website inspect my repository?</summary>
              <p>
                No. This website contains recorded examples only. Local inspection requires the Rust
                application, a supported Node runtime, and your project’s installed tools.
              </p>
            </details>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <a className="brand" href="#top">
          <Mark small />
          <span>ModuleLens</span>
        </a>
        <CreatorCredit />
        <a href={repo}>
          Built in the open, when ready <ArrowUpRight size={12} />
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
