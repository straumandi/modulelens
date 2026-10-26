import { CreatorCredit } from './CreatorCredit';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Code2,
  Copy,
  FileCode2,
  Folder,
  FolderOpen,
  Info,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
  ExternalLink,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import {
  ContractError,
  apiErrorMessage,
  parseAnalysisTask,
  parseImportList,
  parseRecordedExamples,
  parseReport,
  parseSessionInfo,
  parseTrustGranted,
  parseWatchStatus,
  type AnalysisTask,
  type Context,
  type ImportItem,
  type Observation,
  type RecordedExamples,
  type Report,
  type ResolverStatus,
  type WatchStatus,
} from '../contracts';
import rawExamples from '../contracts/demo.json';
import { readJson } from '../contracts/response.mjs';
import { Button, Heading, Mark, Modal, cn, plural } from './primitives';
import { ThemeButton } from './theme';
import { contextNames as names, contextSymbols as symbols } from './contexts';

// The bundled example is validated like any other boundary input before it is rendered.
const recorded: { examples: RecordedExamples; error: Error | null } = (() => {
  try {
    return { examples: parseRecordedExamples(rawExamples), error: null };
  } catch (error) {
    return {
      examples: { provenance: '', recordedAt: '', imports: [], reports: [] },
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
})();
const examples = recorded.examples;
const contexts: Context[] = ['typescript', 'vite', 'node'];
const statuses: Record<ResolverStatus, string> = {
  resolved: 'Resolved',
  unresolved: 'Unresolved',
  unsupported: 'Unavailable',
  not_applicable: 'Outside scope',
  failed: 'Adapter failed',
};
const sameContexts = (report: Report, selected: Context[]) =>
  report.observations
    .map((o) => o.context)
    .sort()
    .join(',') === [...selected].sort().join(',');
function sessionCredential() {
  try {
    const params = new URLSearchParams(location.hash.slice(1));
    const token = params.get('session');
    if (token) {
      sessionStorage.setItem('modulelens-session', token);
      history.replaceState(null, '', location.pathname + location.search);
    }
    return sessionStorage.getItem('modulelens-session') || '';
  } catch {
    return '';
  }
}
const credential = sessionCredential();
const emptyImports: ImportItem[] = [];

// A saved report may be as large as the CLI accepts.
const reportFileLimit = 16 * 1024 * 1024;
/** Reads a user-chosen report file. It is offline evidence: nothing is re-resolved. */
async function readReportFile(file: File): Promise<Report> {
  if (file.size > reportFileLimit)
    throw new ContractError('The selected file is larger than the 16 MiB a report may be.');
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new ContractError(
      'The selected file is not JSON. Choose a report exported by ModuleLens.',
    );
  }
  return parseReport(data, 'The selected report');
}

// Transport budget for one API response, enforced while streaming.
const responseLimit = 4 * 1024 * 1024;
async function api<T>(
  path: string,
  parse: (body: unknown) => T,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  headers.set('Authorization', `Bearer ${credential}`);
  const response = await fetch(`/api${path}`, { ...options, headers });
  const body = await readJson(response, responseLimit);
  if (!response.ok) {
    throw new Error(apiErrorMessage(body) ?? 'The local service could not complete the request.');
  }
  return parse(body);
}
function ContextIcon({ context }: { context: Context }) {
  return (
    <span className={cn('context-icon', context === 'typescript' && 'ts')}>{symbols[context]}</span>
  );
}
function StatusIcon({ status, size = 13 }: { status: ResolverStatus; size?: number }) {
  return status === 'resolved' ? (
    <CircleCheck size={size} />
  ) : status === 'unresolved' || status === 'failed' ? (
    <CircleAlert size={size} />
  ) : (
    <CircleDashed size={size} />
  );
}

/** One short sentence for the watch status line; it only changes when the state does. */
function watchMessage(status: WatchStatus | undefined): string {
  if (!status || status.state === 'off') return 'Off. Results refresh when you select Re-run.';
  if (status.state === 'starting') return 'Taking the first snapshot of the project…';
  if (status.state === 'failed') return status.error;
  const scope = status.limited
    ? `Watching the first ${plural(status.observed, 'file', 'files')}; the rest of this large project needs Re-run.`
    : `Watching ${plural(status.observed, 'source, config and lock file', 'source, config and lock files')}.`;
  const change = status.lastChange;
  if (!change) return `${scope} Changes re-run the trusted project tools.`;
  const more =
    change.total > 1 ? ` and ${plural(change.total - 1, 'other file', 'other files')}` : '';
  return `${change.configuration ? 'Configuration' : 'Source'} changed: ${change.paths[0]}${more}. ${scope}`;
}

export function Inspector({ embedded = false }: { embedded?: boolean }) {
  const live = !!credential && !embedded;
  const WorkspaceTag = embedded ? 'section' : 'main';
  // Embedded in the site, the page owns h1 and the section h2; the inspector starts at h3.
  const level = (n: number) => (embedded ? n + 2 : n);
  const [selectedId, setSelectedId] = useState('');
  const [selectedContexts, setSelectedContexts] = useState<Context[]>(contexts);
  const [query, setQuery] = useState('');
  const [evidenceContext, setEvidenceContext] = useState<Context>('typescript');
  const [evidenceTab, setEvidenceTab] = useState<'configuration' | 'trace'>('configuration');
  const [revision, setRevision] = useState(0);
  const [analysis, setAnalysis] = useState<{
    key: string;
    task: AnalysisTask | null;
    error: Error | null;
  }>({ key: '', task: null, error: null });
  const [lastResult, setLastResult] = useState<{
    key: string;
    revision: number;
    generation: number;
    time: string;
    report: Report;
  } | null>(null);
  const [cancelError, setCancelError] = useState('');
  const cancelRef = useRef<() => void>(() => {});
  // Focus returns to Re-run once a cancelled analysis settles, instead of falling to the page.
  const rerunRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [includeSource, setIncludeSource] = useState(false);
  const [includeTrace, setIncludeTrace] = useState(false);
  const [toast, setToast] = useState('');
  // A reopened report replaces the live or recorded view until it is closed.
  const [saved, setSaved] = useState<{ report: Report; name: string } | null>(null);
  const savedMode = useRef(false);
  const active = live && !saved;
  const [openError, setOpenError] = useState<Error | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const evidenceRef = useRef<HTMLHeadingElement>(null);
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => api('/session', parseSessionInfo),
    enabled: active,
    retry: false,
  });
  const importsQuery = useQuery({
    queryKey: ['imports'],
    queryFn: () => api('/imports', parseImportList),
    enabled: active && session.data?.trusted === true,
    retry: false,
  });
  const trust = useMutation({
    mutationFn: () => api('/trust', parseTrustGranted, { method: 'POST', body: '{}' }),
    onSuccess: () => session.refetch(),
  });
  const queryClient = useQueryClient();
  const watchQuery = useQuery({
    queryKey: ['watch'],
    queryFn: () => api('/watch', parseWatchStatus),
    enabled: active && session.data?.trusted === true,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.state === 'watching' || query.state.data?.state === 'starting'
        ? 1000
        : false,
  });
  const watchToggle = useMutation({
    mutationFn: (enabled: boolean) =>
      api('/watch', parseWatchStatus, { method: 'POST', body: JSON.stringify({ enabled }) }),
    onSuccess: (status) => queryClient.setQueryData(['watch'], status),
  });
  const watchStatus = watchQuery.data;
  const watching = watchStatus?.state === 'watching' || watchStatus?.state === 'starting';
  const generation = watchStatus?.generation ?? 0;
  const seenGeneration = useRef<number | null>(null);
  const refetchImports = importsQuery.refetch;
  useEffect(() => {
    if (!watchStatus) return;
    const previous = seenGeneration.current;
    seenGeneration.current = watchStatus.generation;
    if (previous === null || previous === watchStatus.generation) return;
    // The project changed: rediscover imports and re-query the selected import. The previous
    // result stays visible, labelled stale, until the new generation's result arrives.
    void refetchImports();
    setRevision((value) => value + 1);
  }, [watchStatus, refetchImports]);
  const imports = live ? importsQuery.data?.imports || emptyImports : examples.imports;
  const selected =
    imports.find((i) => i.id === selectedId) ||
    imports.find((i) => i.importer === 'src/server.ts' && i.specifier === '@/lib/money') ||
    imports[0];
  const selectionKey = JSON.stringify([
    selected?.importer,
    selected?.specifier,
    selectedContexts,
    'esm',
  ]);
  useEffect(() => {
    if (!active || !selected || !session.data?.trusted) return;
    let disposed = false;
    let cancelled = false;
    let id = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const publishError = (error: unknown) => {
      if (!disposed)
        setAnalysis({
          key: selectionKey,
          task: null,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      else
        setToast(
          'Superseded analysis cleanup failed. Close the local session to stop its workers.',
        );
    };
    const cancel = async () => {
      cancelled = true;
      if (id) await api(`/analyses/${id}`, parseAnalysisTask, { method: 'DELETE' });
    };
    setCancelError('');
    cancelRef.current = () => {
      setCancelError('');
      void cancel().catch((error: unknown) => {
        if (!disposed)
          setCancelError(
            `Cancellation failed: ${error instanceof Error ? error.message : String(error)} Retry Cancel or close the local session.`,
          );
      });
    };
    setAnalysis({ key: selectionKey, task: null, error: null });
    const poll = async (current: AnalysisTask): Promise<void> => {
      if (disposed || savedMode.current) return;
      setAnalysis({ key: selectionKey, task: current, error: null });
      if (current.status === 'completed') {
        if (
          current.report.importer !== selected.importer ||
          current.report.specifier !== selected.specifier ||
          !sameContexts(current.report, selectedContexts)
        ) {
          throw new Error(
            'The analysis result does not match the selected request. Re-run the analysis.',
          );
        }
        setLastResult({
          key: selectionKey,
          revision,
          generation: current.generation,
          time: new Date().toLocaleTimeString(),
          report: current.report,
        });
      } else if (current.status === 'queued' || current.status === 'resolving') {
        timer = setTimeout(() => {
          void api(`/analyses/${id}`, parseAnalysisTask).then(poll).catch(publishError);
        }, 350);
      }
    };
    void api('/analyses', parseAnalysisTask, {
      method: 'POST',
      body: JSON.stringify({
        importer: selected.importer,
        specifier: selected.specifier,
        contexts: selectedContexts,
        mode: 'esm',
      }),
    })
      .then(async (task) => {
        id = task.id;
        if (disposed || cancelled || savedMode.current) await cancel();
        if (!disposed) await poll(task);
      })
      .catch(publishError);
    return () => {
      disposed = true;
      clearTimeout(timer);
      void cancel().catch(publishError);
    };
  }, [active, selected, selectedContexts, selectionKey, revision, session.data?.trusted]);
  const currentTask = analysis.key === selectionKey ? analysis.task : null;
  const noImports = live && !!importsQuery.data && importsQuery.data.imports.length === 0 && !query;
  const missingSelection =
    live && !!selectedId && !!importsQuery.data && !imports.some((i) => i.id === selectedId);
  const lastReport = lastResult?.key === selectionKey ? lastResult.report : null;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  const report = saved
    ? saved.report
    : live
      ? lastReport &&
        lastReport.importer === selected?.importer &&
        lastReport.specifier === selected?.specifier &&
        sameContexts(lastReport, selectedContexts)
        ? lastReport
        : null
      : examples.reports.find(
          (r) =>
            r.importer === selected?.importer &&
            r.specifier === selected?.specifier &&
            sameContexts(r, selectedContexts),
        );
  const busy =
    active &&
    !!selected &&
    (!currentTask || currentTask.status === 'queued' || currentTask.status === 'resolving') &&
    !analysis.error;
  useEffect(() => {
    if (busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    rerunRef.current?.focus();
  }, [busy]);
  const upToDate =
    live &&
    lastResult?.revision === revision &&
    currentTask?.status === 'completed' &&
    (!watching || lastResult.generation >= generation);
  const error =
    (!live && recorded.error) ||
    session.error ||
    importsQuery.error ||
    (analysis.key === selectionKey ? analysis.error : null) ||
    (currentTask?.status === 'failed' ? new Error(currentTask.error) : null);
  const groups = useMemo(() => {
    const groups = new Map<string, ImportItem[]>();
    for (const item of imports.filter((i) =>
      `${i.importer} ${i.specifier}`.toLowerCase().includes(query.toLowerCase()),
    )) {
      groups.set(item.importer, [...(groups.get(item.importer) || []), item]);
    }
    return [...groups];
  }, [imports, query]);
  const activeObservation =
    report?.observations.find((o) => o.context === evidenceContext) || report?.observations[0];
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast('Copied to clipboard.');
    } catch {
      setToast('Clipboard unavailable. Select and copy the visible text instead.');
    }
  };
  const toggleContext = (key: Context) =>
    setSelectedContexts((current) =>
      current.includes(key)
        ? current.length > 1
          ? current.filter((c) => c !== key)
          : current
        : contexts.filter((c) => current.includes(c) || c === key),
    );
  const inspectEvidence = () => {
    setEvidenceContext(
      report?.observations.find((o) => o.status === 'unresolved')?.context || 'typescript',
    );
    setEvidenceTab('configuration');
    evidenceRef.current?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
    evidenceRef.current?.focus({ preventScroll: true });
  };
  // The preview and the download are the same text, so the user reviews exactly what is shared.
  const exported = useMemo(() => {
    if (!report) return null;
    const observations = report.observations.map((o) => ({
      ...o,
      evidence: includeTrace ? o.evidence : o.evidence.filter((e) => e.kind !== 'trace'),
    }));
    const evidenceCount = observations.reduce((n, o) => n + o.evidence.length, 0);
    return {
      text: JSON.stringify(
        { ...report, source: includeSource ? report.source : [], observations },
        null,
        2,
      ),
      summary: `${evidenceCount} evidence items from ${observations.length} ${observations.length === 1 ? 'context' : 'contexts'}. Source excerpt ${includeSource ? 'included' : 'excluded'}; compiler trace ${includeTrace ? 'included' : 'excluded'}.`,
    };
  }, [report, includeSource, includeTrace]);
  const openReport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const opened = await readReportFile(file);
      savedMode.current = true;
      cancelRef.current();
      setSaved({ report: opened, name: file.name });
      setOpenError(null);
      setEvidenceContext(opened.observations[0]?.context ?? 'typescript');
      setEvidenceTab('configuration');
      setToast('Saved report opened. No project tools ran.');
    } catch (error) {
      setOpenError(error instanceof Error ? error : new Error(String(error)));
    }
  };
  const closeSaved = () => {
    savedMode.current = false;
    setSaved(null);
    setToast(live ? 'Saved report closed. Showing the local session.' : 'Saved report closed.');
  };
  const shown = saved ? saved.report : selected;
  const download = () => {
    if (!exported) return;
    const url = URL.createObjectURL(new Blob([exported.text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'modulelens-report.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportOpen(false);
    setToast('Report exported. Source and trace follow your selections.');
  };
  const summary = report
    ? `${report.specifier} · ${report.importer}:${report.line}\n\n${report.finding.title}\n${report.finding.description}\n\n${report.observations.map((o) => `${names[o.context]}: ${o.status}${o.target ? ` → ${o.target}` : ''}`).join('\n')}\n\nResolution only. Modules were not loaded.`
    : '';

  return (
    <div className={cn('app-shell', embedded && 'embedded-inspector')}>
      {!embedded && (
        <a className="skip-link" href="#inspection">
          Skip to import inspection
        </a>
      )}
      <header className="app-header">
        <div className="header-left">
          <a className="brand" href="#inspection" aria-label="ModuleLens inspector">
            <Mark />
            <span>
              Module<span className="brand-lens">Lens</span>
            </span>
          </a>
          <span className="version-label">0.1 / preview</span>
          <span className="project-label">
            <Folder size={15} />
            {live ? session.data?.projectName || 'Connecting…' : 'example-api'}
            <ChevronRight size={12} />
          </span>
        </div>
        <div className="header-right">
          <span className={cn('badge', live && !saved ? 'badge-cyan' : '')}>
            <span className="dot" />
            {saved ? 'Saved report' : live ? 'Local session' : 'Recorded example'}
          </span>
          <span className="header-divider" />
          {!embedded && <ThemeButton />}
          <Button
            size="icon"
            variant="ghost"
            aria-label="How to run ModuleLens locally"
            onClick={() => setHelpOpen(true)}
          >
            <Terminal size={17} />
          </Button>
        </div>
      </header>
      {saved ? (
        <div className="notice saved-notice" role="status">
          <FolderOpen size={13} />
          <span>
            <strong>Saved report · offline evidence.</strong> Opened from{' '}
            <span className="mono">{saved.name}</span>. These observations were recorded when it was
            exported; no project tools ran.
          </span>
          <button className="notice-link" onClick={closeSaved}>
            Close saved report <X size={12} aria-hidden="true" />
          </button>
        </div>
      ) : (
        !live && (
          <div className="notice">
            <Info size={13} />
            <span>
              <strong>Explore a real recorded result.</strong> These observations came from the
              bundled fixture. No project is connected.
            </span>
            <button className="notice-link" onClick={() => setHelpOpen(true)}>
              Run on your project <span aria-hidden="true">↗</span>
            </button>
          </div>
        )
      )}
      <div className="app-layout">
        <aside className="import-sidebar" aria-label="Project imports">
          <span className="panel-kicker">01 / Choose an import</span>
          <div className="search-box">
            <Search size={15} />
            <input
              ref={searchRef}
              aria-label="Search imports"
              placeholder="Search imports…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <kbd className="kbd">⌘K</kbd>
          </div>
          <div>
            <div className="sidebar-label">
              <span>Source imports</span>
              <span>{imports.length}</span>
            </div>
            {missingSelection && selected && (
              <p role="status" className="muted sidebar-note">
                The import you chose is no longer in the project. Showing{' '}
                <span className="mono">{selected.specifier}</span> instead.
              </p>
            )}
            {live && importsQuery.isFetching && importsQuery.data && (
              <p role="status" className="muted sidebar-note">
                Rediscovering imports…
              </p>
            )}
            {live && importsQuery.data?.limited && (
              <p role="status" className="muted">
                Discovery stopped at a scan limit. Query an import directly if it is missing.
              </p>
            )}
            {live && (importsQuery.data?.skippedCount || 0) > 0 && (
              <details>
                <summary>{importsQuery.data?.skippedCount} imports or files skipped</summary>
                <ul>
                  {importsQuery.data?.skipped?.map((item, i) => (
                    <li key={i}>
                      {item.importer}:{item.line} · {item.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <nav className="imports-list" aria-label="Choose an import">
              {groups.map(([file, items]) => (
                <div className="file-group" key={file}>
                  <div className="file-name">
                    <FileCode2 size={13} />
                    <span className="mono">{file}</span>
                  </div>
                  {items.map((item) => (
                    <button
                      key={item.id}
                      className="import-button"
                      aria-current={!saved && selected?.id === item.id ? 'true' : undefined}
                      onClick={() => {
                        // Choosing an import returns to the live or recorded view.
                        savedMode.current = false;
                        setSaved(null);
                        setSelectedId(item.id);
                      }}
                    >
                      <Code2 size={12} />
                      <span className="mono">{item.specifier}</span>
                      <ChevronRight className="end-icon" size={12} />
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            {!groups.length && (
              <div className="sidebar-empty" role="status">
                {query ? (
                  <>
                    <p>No matching literal imports.</p>
                    <button className="notice-link" onClick={() => setQuery('')}>
                      Clear search
                    </button>
                  </>
                ) : noImports ? (
                  <p>
                    No literal imports found. Discovery reads <span className="mono">.ts</span> and{' '}
                    <span className="mono">.js</span> sources outside{' '}
                    <span className="mono">node_modules</span>, build and hidden folders.
                  </p>
                ) : (
                  <p>Your imports will appear here.</p>
                )}
              </div>
            )}
          </div>
          <div className="sidebar-bottom">
            <ShieldCheck size={18} />
            <strong>Local by design.</strong>ModuleLens does not upload your source.
            <br />
            No account. No automatic fixes.
          </div>
        </aside>
        <WorkspaceTag className="workspace" id="inspection">
          <div className="workspace-intro">
            <span className="eyebrow">02 / Compare contexts</span>
            <Heading level={level(1)}>Follow the import.</Heading>
            <p>
              See where your tools agree, where they don’t,
              <br className="desktop-break" /> and the evidence behind each result.
            </p>
          </div>
          {active && !session.data?.trusted && !error ? (
            <div className="empty-state trust-state">
              <LockKeyhole size={34} />
              <Heading level={level(2)}>Your project, your permission.</Heading>
              <p>
                ModuleLens needs to run the installed compiler and Vite configuration to ask them
                how an import resolves.
              </p>
              <div className="trust-list">
                Project configuration and plugins can execute code.
                <br />
                Application modules are not loaded for this analysis.
                <br />
                Only continue if you trust this project.
              </div>
              <Button variant="primary" disabled={trust.isPending} onClick={() => trust.mutate()}>
                {trust.isPending ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <ShieldCheck size={15} />
                )}
                Trust project for this session
              </Button>
            </div>
          ) : (
            <>
              {active && session.data?.trusted && (
                <div className="watch-bar">
                  <Button
                    size="small"
                    variant={watching ? 'primary' : 'secondary'}
                    aria-pressed={watching}
                    aria-describedby="watch-status"
                    disabled={watchToggle.isPending || !watchStatus}
                    onClick={() => watchToggle.mutate(!watching)}
                  >
                    {watching ? <Eye size={12} /> : <EyeOff size={12} />}
                    Watch project
                  </Button>
                  <span id="watch-status" className="watch-status" role="status">
                    {watchToggle.error
                      ? `Watch could not be changed: ${watchToggle.error.message}`
                      : watchQuery.error
                        ? `Watch status is unavailable: ${watchQuery.error.message}`
                        : watchMessage(watchStatus)}
                  </span>
                </div>
              )}
              {openError && (
                <div className="error-box" role="alert">
                  {openError.message}
                  <div style={{ marginTop: 10 }}>
                    <Button size="small" onClick={() => setOpenError(null)}>
                      Dismiss
                    </Button>
                  </div>
                </div>
              )}

              {cancelError && (
                <div className="error-box" role="alert">
                  {cancelError}
                </div>
              )}
              {error && !saved && (
                <div className="error-box" role="alert">
                  {error.message}
                  <div style={{ marginTop: 10 }}>
                    <Button
                      size="small"
                      onClick={() => {
                        void session.refetch();
                        void importsQuery.refetch();
                        setRevision((value) => value + 1);
                      }}
                    >
                      Retry
                    </Button>
                  </div>
                </div>
              )}
              {shown && (
                <>
                  <div>
                    <div className="selection-box">
                      <code>{shown.specifier}</code>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Copy import specifier"
                        onClick={() => copy(shown.specifier)}
                      >
                        <Copy size={15} />
                      </Button>
                    </div>
                    <div className="importer-line">
                      Imported in{' '}
                      <code>
                        {shown.importer}:{shown.line}
                      </code>
                    </div>
                  </div>
                  {saved ? (
                    <div className="scope-row">
                      <span className="scope-label">Recorded in</span>
                      <span className="muted" style={{ fontSize: 'var(--text-meta)' }}>
                        {saved.report.observations.map((o) => names[o.context]).join(', ')}
                      </span>
                    </div>
                  ) : (
                    selected && (
                      <div className="scope-row">
                        <span className="scope-label">Compare in</span>
                        {contexts.map((context) => (
                          <button
                            key={context}
                            className="scope-button"
                            aria-pressed={selectedContexts.includes(context)}
                            onClick={() => toggleContext(context)}
                          >
                            <span className="scope-check">
                              {selectedContexts.includes(context) ? (
                                <Check size={11} />
                              ) : (
                                <span style={{ width: 11, display: 'inline-block' }} />
                              )}
                            </span>
                            {names[context]}
                          </button>
                        ))}
                        <Button
                          ref={rerunRef}
                          size="small"
                          disabled={!live || busy}
                          title={
                            !live
                              ? 'This is a recorded example. Run locally to re-query your tools.'
                              : undefined
                          }
                          onClick={() => setRevision((value) => value + 1)}
                        >
                          {busy ? (
                            <LoaderCircle size={12} className="spin" />
                          ) : (
                            <RefreshCw size={12} />
                          )}
                          Re-run
                        </Button>
                        {busy && (
                          <Button
                            size="small"
                            variant="ghost"
                            onClick={() => {
                              restoreFocus.current = true;
                              cancelRef.current();
                            }}
                          >
                            Cancel analysis
                          </Button>
                        )}
                      </div>
                    )
                  )}
                </>
              )}
              {busy && !report && (
                <div className="empty-state" role="status">
                  <LoaderCircle className="spin" size={25} />
                  <p>Asking the selected project tools…</p>
                </div>
              )}
              {report && (
                <>
                  <section aria-label="Resolver comparison" aria-busy={busy}>
                    <div className="section-caption">
                      <strong>Resolution across contexts</strong>
                      <span className="badge">
                        {busy
                          ? 'Stale · refreshing observations…'
                          : saved
                            ? 'Saved observations'
                            : live
                              ? upToDate
                                ? 'Live observations'
                                : 'Stale observations'
                              : 'Recorded observations'}
                      </span>
                    </div>
                    {active && lastReport && lastResult && (
                      <p className="muted observation-meta" role="status">
                        {report.importer} · {report.specifier} · Request revision{' '}
                        {lastResult.revision + 1} · Observed {lastResult.time}
                        {watching
                          ? ` in project generation ${lastResult.generation}. Refreshes when the project changes.`
                          : '. Re-run after changes, or turn on Watch project.'}
                      </p>
                    )}
                    <div className={cn('resolver-grid', `count-${report.observations.length}`)}>
                      {report.observations.map((observation) => (
                        <ResolverCard
                          key={observation.context}
                          observation={observation}
                          selected={activeObservation?.context === observation.context}
                          onSelect={() => {
                            setEvidenceContext(observation.context);
                            setEvidenceTab('configuration');
                          }}
                        />
                      ))}
                    </div>
                  </section>
                  <section
                    className="explanation"
                    data-severity={report.finding.severity}
                    aria-label="Explanation"
                  >
                    <span className="finding-icon">
                      {report.finding.severity === 'success' ? (
                        <CheckCheck size={18} />
                      ) : (
                        <Info size={18} />
                      )}
                    </span>
                    <div>
                      <span className="finding-label">WHAT THE OBSERVATIONS SHOW</span>
                      <Heading level={level(2)}>{report.finding.title}</Heading>
                      <p>{report.finding.description}</p>
                      <button className="text-link" onClick={inspectEvidence}>
                        Inspect the evidence <ArrowRight size={13} />
                      </button>
                      <div className="observation-source">
                        <span className="dot" />
                        {report.finding.confidence} · {report.finding.ruleId}
                      </div>
                    </div>
                  </section>
                  <details className="next-details">
                    <summary>What should I check next?</summary>
                    <p>{report.finding.nextStep}</p>
                  </details>
                </>
              )}
              {!report && !busy && !error && (
                <div
                  className="empty-state"
                  role={importsQuery.isPending && live ? 'status' : undefined}
                >
                  <Search size={28} />
                  <Heading level={level(2)}>
                    {importsQuery.isPending && live
                      ? 'Discovering imports…'
                      : noImports
                        ? 'No imports to inspect yet.'
                        : 'Choose an import to inspect.'}
                  </Heading>
                  {noImports ? (
                    <>
                      <p>
                        Ask about one import directly from the terminal; it uses the same resolvers:
                      </p>
                      <code className="command-line">
                        modulelens explain --project . --file src/index.ts --import
                        &lt;specifier&gt;
                      </code>
                    </>
                  ) : (
                    <p>
                      Start with an import in the sidebar. The comparison shows only the contexts
                      you select.
                    </p>
                  )}
                </div>
              )}
              {active && currentTask?.status === 'cancelled' && report && (
                <p className="muted" role="status" style={{ fontSize: 'var(--text-meta)' }}>
                  Analysis cancelled. The result above is from an earlier request; re-run when
                  ready.
                </p>
              )}
              {active && currentTask?.status === 'cancelled' && !report && (
                <div className="empty-state" role="status">
                  <CircleDashed size={26} />
                  <Heading level={level(2)}>Analysis cancelled.</Heading>
                  <p>No result was recorded for this request. Re-run when you are ready.</p>
                  <Button size="small" onClick={() => setRevision((value) => value + 1)}>
                    <RefreshCw size={12} /> Re-run
                  </Button>
                </div>
              )}
            </>
          )}
          <footer className="workspace-footer">
            <p>
              <Info size={12} />
              Resolution only · Modules are not loaded
            </p>
            <div className="footer-actions">
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                hidden
                tabIndex={-1}
                aria-label="Saved report file"
                onChange={(e) => {
                  void openReport(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Button size="small" onClick={() => fileRef.current?.click()}>
                <FolderOpen size={12} />
                Open report
              </Button>
              <Button size="small" disabled={!report} onClick={() => copy(summary)}>
                <Copy size={12} />
                Copy summary
              </Button>
              <Button size="small" disabled={!report} onClick={() => setExportOpen(true)}>
                <ArrowDownToLine size={12} />
                Export report
              </Button>
            </div>
          </footer>
        </WorkspaceTag>
        <aside className="evidence-panel" aria-label="Resolution evidence">
          <span className="panel-kicker">03 / Inspect the evidence</span>
          <div className="evidence-heading">
            <Heading level={level(2)} tabIndex={-1} ref={evidenceRef}>
              Evidence
            </Heading>
            <span className="badge">Read only</span>
          </div>
          <div className="tabs" role="tablist" aria-label="Evidence view">
            {(['configuration', 'trace'] as const).map((tab) => (
              <button
                key={tab}
                id={`tab-${tab}`}
                className="tab"
                role="tab"
                aria-selected={evidenceTab === tab}
                aria-controls={`panel-${tab}`}
                tabIndex={evidenceTab === tab ? 0 : -1}
                onKeyDown={(e) => {
                  const tabs = ['configuration', 'trace'] as const;
                  const i = tabs.indexOf(tab);
                  const next =
                    e.key === 'ArrowRight'
                      ? tabs[(i + 1) % tabs.length]
                      : e.key === 'ArrowLeft'
                        ? tabs[(i - 1 + tabs.length) % tabs.length]
                        : e.key === 'Home'
                          ? tabs[0]
                          : e.key === 'End'
                            ? tabs[tabs.length - 1]
                            : null;
                  if (!next) return;
                  e.preventDefault();
                  setEvidenceTab(next);
                  document.getElementById(`tab-${next}`)?.focus();
                }}
                onClick={() => setEvidenceTab(tab)}
              >
                {tab === 'configuration' ? 'Configuration' : 'Trace'}
              </button>
            ))}
          </div>
          {activeObservation ? (
            <div role="tabpanel" id={`panel-${evidenceTab}`} aria-labelledby={`tab-${evidenceTab}`}>
              <div className="evidence-context">
                <ContextIcon context={activeObservation.context} />
                {names[activeObservation.context]}
                <span
                  className="faint mono"
                  style={{ marginLeft: 'auto', fontSize: 'var(--text-caption)' }}
                >
                  {activeObservation.version}
                </span>
              </div>
              <dl className="evidence-list">
                {activeObservation.evidence
                  .filter((e) =>
                    evidenceTab === 'trace' ? e.kind === 'trace' : e.kind !== 'trace',
                  )
                  .map((entry, index) => (
                    <div className="evidence-item" key={index}>
                      <dt>{entry.label}</dt>
                      <dd>
                        <div
                          className="evidence-value"
                          tabIndex={0}
                          role="region"
                          aria-label={`${entry.label} value`}
                        >
                          {entry.value}
                        </div>
                      </dd>
                    </div>
                  ))}
              </dl>
              {evidenceTab === 'trace' &&
                !activeObservation.evidence.some((e) => e.kind === 'trace') && (
                  <p className="muted" style={{ fontSize: 'var(--text-meta)', lineHeight: 1.9 }}>
                    No compiler trace was included for this context. The configuration view
                    preserves its recorded response.
                  </p>
                )}
              {report && report.source.length > 0 && (
                <div className="source-block">
                  <Heading level={level(3)}>
                    Source · <span className="mono">{report.importer}</span>
                  </Heading>
                  <div
                    className="code-block"
                    tabIndex={0}
                    role="region"
                    aria-label="Source excerpt"
                  >
                    {report.source.map((line) => (
                      <div
                        key={line.line}
                        className={cn('code-line', line.line === report.line && 'active')}
                      >
                        <span className="line-number">{line.line}</span>
                        <code>{line.text}</code>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p
              role="tabpanel"
              id={`panel-${evidenceTab}`}
              aria-labelledby={`tab-${evidenceTab}`}
              className="muted"
              style={{ fontSize: 'var(--text-meta)', lineHeight: 1.9 }}
            >
              Select a resolver result to follow its evidence.
            </p>
          )}
        </aside>
      </div>
      {!embedded && (
        <footer className="creator-strip" aria-label="Creator">
          <span className="creator-strip-note">Independent tooling. Built with care.</span>
          <CreatorCredit />
        </footer>
      )}
      <Modal
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="A report you can review."
        description="Export the selected observations and explanation as JSON. Review paths and diagnostics before sharing it."
      >
        <p className="export-summary">{exported?.summary}</p>
        <pre
          role="region"
          aria-label="Export preview"
          className="command-example export-preview"
          tabIndex={0}
        >
          {exported?.text}
        </pre>
        <label className="dialog-row">
          <input
            type="checkbox"
            checked={includeSource}
            onChange={(e) => setIncludeSource(e.target.checked)}
          />
          <span>
            Include source excerpt
            <br />
            <small>Off by default. May contain application code.</small>
          </span>
        </label>
        <label className="dialog-row">
          <input
            type="checkbox"
            checked={includeTrace}
            onChange={(e) => setIncludeTrace(e.target.checked)}
          />
          <span>
            Include full compiler trace
            <br />
            <small>Off by default. Can contain local filesystem paths.</small>
          </span>
        </label>
        <div className="dialog-actions">
          <Button onClick={() => setExportOpen(false)}>Cancel</Button>
          <Button variant="primary" onClick={download}>
            <ArrowDownToLine size={14} />
            Export JSON
          </Button>
        </div>
      </Modal>
      <Modal
        open={helpOpen}
        onOpenChange={setHelpOpen}
        title="Bring your own import."
        description="This source preview runs locally. Build the checkout, then open a project. The inspector will ask before running its installed tools."
      >
        <div role="region" aria-label="Command example" className="command-example" tabIndex={0}>
          pnpm install
          <br />
          pnpm build:web
          <br />
          cargo run -- open /path/to/project
          <br />
          cargo run -- open /path/to/project --trust --watch
        </div>
        <p className="muted" style={{ fontSize: 'var(--text-meta)' }}>
          TypeScript 5.9, Vite 7 client resolution, and the selected Node ESM/CommonJS mode are the
          tested contexts. Add --watch to refresh results when source, config, package or lock files
          change. No installable npm release exists yet.
        </p>
        <Button asChild variant="primary">
          <a
            href="https://github.com/straumandi/modulelens#readme"
            target="_blank"
            rel="noreferrer"
          >
            Open setup guide <ExternalLink size={13} />
          </a>
        </Button>
      </Modal>
      {/* The live region stays mounted so screen readers announce each new message. */}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  );
}
function ResolverCard({
  observation: o,
  selected,
  onSelect,
}: {
  observation: Observation;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      className="resolver-card"
      data-selected={selected}
      aria-pressed={selected}
      onClick={onSelect}
      aria-label={`Inspect ${names[o.context]} evidence: ${statuses[o.status]}, ${o.target ? `resolves to ${o.target}` : 'no target found'}`}
    >
      <span className="resolver-name">
        <ContextIcon context={o.context} />
        {names[o.context]}
      </span>
      <span className="context-version">{o.version}</span>
      <span className={cn('status', o.status)}>
        <StatusIcon status={o.status} />
        {statuses[o.status]}
      </span>
      <span className="target-label">Resolves to</span>
      <code className="target-path">{o.target || 'No target found'}</code>
      <span className="more">
        View evidence <span aria-hidden="true">↗</span>
      </span>
    </button>
  );
}
