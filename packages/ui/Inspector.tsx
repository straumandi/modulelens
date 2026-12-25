import { CreatorCredit } from './CreatorCredit';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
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
  type ImportList,
  type Observation,
  type RecordedExamples,
  type Report,
  type WatchStatus,
} from '../contracts';
import rawExamples from '../contracts/demo.json';
import { readJson } from '../contracts/response.mjs';
import { Button, Mark, Modal, cn, plural } from './primitives';
import { ThemeButton } from './theme';
import {
  Answer,
  Next,
  Opening,
  Section,
  Tag,
  Workbench,
  type Filter,
  type Group,
} from './workbench';
import {
  answer,
  decidedBy,
  hasProblem,
  liveOpening,
  next,
  opening,
  reason,
  statusWords,
  toolNames,
} from './wording';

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

/** One completed answer of this session, with the state of the project it belongs to. */
interface Result {
  revision: number;
  generation: number;
  time: string;
  report: Report;
}
// Earlier answers mark the list; the oldest is dropped so that a long session stays small.
const resultLimit = 200;
const keep = (all: ReadonlyMap<string, Result>, key: string, result: Result) => {
  const kept = new Map(all);
  kept.delete(key);
  kept.set(key, result);
  const [oldest] = kept.keys();
  if (kept.size > resultLimit && oldest !== undefined) kept.delete(oldest);
  return kept;
};
const requestKey = (item: ImportItem | undefined, asked: Context[]) =>
  JSON.stringify([item?.importer, item?.specifier, asked, 'esm']);
const importId = (item: ImportItem) => item.id;
const importText = (item: ImportItem) => `${item.importer} ${item.specifier}`;

export function Inspector({ embedded = false }: { embedded?: boolean }) {
  const live = !!credential && !embedded;
  const Workspace = embedded ? 'section' : 'main';
  const Footer = embedded ? 'div' : 'footer';
  // Embedded in the site, the page owns h1 and the section h2; the inspector starts at h3.
  const level = (n: number) => (embedded ? n + 2 : n);
  const [selectedId, setSelectedId] = useState('');
  const [selectedContexts, setSelectedContexts] = useState<Context[]>(contexts);
  const [revision, setRevision] = useState(0);
  const [analysis, setAnalysis] = useState<{
    key: string;
    task: AnalysisTask | null;
    error: Error | null;
  }>({ key: '', task: null, error: null });
  const [results, setResults] = useState<ReadonlyMap<string, Result>>(new Map());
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
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => api('/session', parseSessionInfo),
    enabled: active,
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
  const importsQuery = useQuery({
    queryKey: ['imports', generation],
    queryFn: ({ signal }) => api('/imports', parseImportList, { signal }),
    enabled: active && session.data?.trusted === true,
    placeholderData: (previous) => previous,
    gcTime: 0,
    retry: false,
  });
  const imports = live ? importsQuery.data?.imports || emptyImports : examples.imports;
  const selected =
    imports.find((i) => i.id === selectedId) ||
    imports.find((i) => i.importer === 'src/server.ts' && i.specifier === '@/lib/money') ||
    imports[0];
  const selectionKey = requestKey(selected, selectedContexts);
  useEffect(() => {
    if (!active || !selected || !session.data?.trusted) return;
    const lifecycle: {
      disposed: boolean;
      cancelled: boolean;
      id: string;
      timer?: ReturnType<typeof setTimeout>;
    } = { disposed: false, cancelled: false, id: '' };
    const publishError = (error: unknown) => {
      if (!lifecycle.disposed)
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
      lifecycle.cancelled = true;
      if (lifecycle.id)
        await api(`/analyses/${lifecycle.id}`, parseAnalysisTask, { method: 'DELETE' });
    };
    setCancelError('');
    cancelRef.current = () => {
      setCancelError('');
      void cancel().catch((error: unknown) => {
        if (!lifecycle.disposed)
          setCancelError(
            `Cancellation failed: ${error instanceof Error ? error.message : String(error)} Retry Cancel or close the local session.`,
          );
      });
    };
    setAnalysis({ key: selectionKey, task: null, error: null });
    const poll = async (current: AnalysisTask): Promise<void> => {
      if (lifecycle.disposed || savedMode.current) return;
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
        setResults((all) =>
          keep(all, selectionKey, {
            revision,
            generation: current.generation,
            time: new Date().toLocaleTimeString(),
            report: current.report,
          }),
        );
      } else if (current.status === 'queued' || current.status === 'resolving') {
        lifecycle.timer = setTimeout(() => {
          void api(`/analyses/${lifecycle.id}`, parseAnalysisTask).then(poll).catch(publishError);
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
        lifecycle.id = task.id;
        if (lifecycle.disposed || lifecycle.cancelled || savedMode.current) await cancel();
        if (!lifecycle.disposed) await poll(task);
      })
      .catch(publishError);
    return () => {
      lifecycle.disposed = true;
      clearTimeout(lifecycle.timer);
      void cancel().catch(publishError);
    };
  }, [
    active,
    selected,
    selectedContexts,
    selectionKey,
    revision,
    generation,
    session.data?.trusted,
  ]);
  const currentTask = analysis.key === selectionKey ? analysis.task : null;
  const noImports = live && !!importsQuery.data && importsQuery.data.imports.length === 0;
  const missingSelection =
    live && !!selectedId && !!importsQuery.data && !imports.some((i) => i.id === selectedId);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  /** The answer known for an import with the tools chosen now; none is ever guessed. */
  const reportFor = useCallback(
    (item: ImportItem): Report | undefined => {
      if (!live)
        return examples.reports.find(
          (r) =>
            r.importer === item.importer &&
            r.specifier === item.specifier &&
            sameContexts(r, selectedContexts),
        );
      const result = results.get(requestKey(item, selectedContexts));
      return result && result.generation >= generation ? result.report : undefined;
    },
    [live, results, selectedContexts, generation],
  );
  const lastResult = live ? results.get(selectionKey) : undefined;
  const report = saved ? saved.report : live ? lastResult?.report : selected && reportFor(selected);
  const busy =
    active &&
    !!selected &&
    (!currentTask || currentTask.status === 'queued' || currentTask.status === 'resolving') &&
    !(analysis.key === selectionKey && analysis.error);
  useEffect(() => {
    if (busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    rerunRef.current?.focus();
  }, [busy]);
  const upToDate =
    live &&
    lastResult?.revision === revision &&
    currentTask?.status === 'completed' &&
    lastResult.generation >= generation;
  const sessionError = (!live && recorded.error) || session.error || importsQuery.error;
  const analysisError =
    (analysis.key === selectionKey ? analysis.error : null) ||
    (currentTask?.status === 'failed' ? new Error(currentTask.error) : null);
  const groups = useMemo(() => {
    const files = new Map<string, ImportItem[]>();
    for (const item of imports)
      files.set(item.importer, [...(files.get(item.importer) ?? []), item]);
    return [...files].map(([file, items]): Group<ImportItem> => ({
      id: file,
      title: <code>{file}</code>,
      items,
      end: items.some(reportFor) ? <MarkNames asked={selectedContexts} /> : undefined,
    }));
  }, [imports, reportFor, selectedContexts]);
  const filters = useMemo(
    (): Filter<ImportItem>[] => [
      {
        id: 'problem',
        label: 'With a problem',
        test: (item) => {
          const known = reportFor(item);
          return !!known && hasProblem(known);
        },
      },
    ],
    [reportFor],
  );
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
      summary: `${plural(evidenceCount, 'fact', 'facts')} from ${plural(observations.length, 'tool', 'tools')}. Source excerpt ${includeSource ? 'included' : 'excluded'}; compiler trace ${includeTrace ? 'included' : 'excluded'}.`,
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
  const rerun = () => setRevision((value) => value + 1);
  const copyButton = report && (
    <Button onClick={() => copy(summary(report, !saved))}>
      <Copy size={15} /> Copy summary
    </Button>
  );
  const about = selected && (
    <>
      <code>
        {selected.importer}:{selected.line}
      </code>
      <span>
        imports <code>{selected.specifier}</code>
      </span>
    </>
  );
  const actions = (
    <span className="actions">
      {active && (
        <Button ref={rerunRef} disabled={busy} onClick={rerun}>
          {busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />}
          Re-run
        </Button>
      )}
      {busy && (
        <Button
          variant="ghost"
          onClick={() => {
            restoreFocus.current = true;
            cancelRef.current();
          }}
        >
          Cancel analysis
        </Button>
      )}
      {copyButton}
    </span>
  );
  const answeredHere = live ? imports.map(reportFor).filter((r) => r !== undefined) : [];
  const sentence = live
    ? liveOpening(imports.length, answeredHere)
    : opening(imports.map(reportFor).filter((r) => r !== undefined));

  return (
    <div
      className={cn('inspector', embedded && 'embedded')}
      id={embedded ? 'sample-inspector' : 'top'}
    >
      {!embedded && (
        <a className="skip-link" href="#inspection">
          Skip to import inspection
        </a>
      )}
      <header className="app-header">
        <a className="brand" href="#inspection" aria-label="ModuleLens inspector">
          <Mark />
          <span>
            Module<span className="brand-lens">Lens</span>
          </span>
        </a>
        <span className="version-label">preview</span>
        <div className="header-center">
          {saved ? 'Saved report' : live ? 'Local session' : 'Recorded example'}
        </div>
        <div className="header-actions">
          {!live && <Button onClick={() => setHelpOpen(true)}>Use your project</Button>}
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
          <Button onClick={() => fileRef.current?.click()}>
            <FolderOpen size={16} /> Open report
          </Button>
          {report && (
            <Button onClick={() => setExportOpen(true)}>
              <ArrowDownToLine size={16} /> Export
            </Button>
          )}
          {!embedded && <ThemeButton />}
        </div>
      </header>
      <Workspace id="inspection" className="workspace">
        {openError && (
          <Problem message={openError.message}>
            <Button size="small" onClick={() => setOpenError(null)}>
              Dismiss
            </Button>
          </Problem>
        )}
        {saved ? (
          <>
            <div className="notice saved-notice" role="status">
              <span>
                <strong>Saved report.</strong> Opened from <code>{saved.name}</code>. You see what
                was recorded; no project tools ran.
              </span>
              <Button size="small" onClick={closeSaved}>
                <X size={15} aria-hidden="true" /> Close report
              </Button>
            </div>
            <div className="wb-frame">
              <div className="wb solo">
                <section className="wb-detail" aria-label="Saved answer">
                  <ReportAnswer
                    report={saved.report}
                    base={1}
                    level={level}
                    actions={actions}
                    canSwitch={false}
                    origin={`Saved report from the project ${saved.report.projectName}`}
                  />
                </section>
              </div>
            </div>
          </>
        ) : (
          <>
            {sessionError && (
              <Problem message={sessionError.message}>
                <Button
                  size="small"
                  onClick={() => {
                    void session.refetch();
                    void importsQuery.refetch();
                  }}
                >
                  Retry
                </Button>
              </Problem>
            )}
            {active && session.data && !session.data.trusted && (
              <>
                <Opening level={level(1)} title={`Do you trust ${session.data.projectName}?`}>
                  To see where an import goes, ModuleLens runs the TypeScript and Vite that are
                  installed in this project.
                </Opening>
                <div className="trust-body">
                  <ul>
                    <li>The project&apos;s configuration and plugins can run code.</li>
                    <li>Your application is not loaded.</li>
                    <li>Your choice counts for this session only.</li>
                  </ul>
                  {trust.error && <Problem message={trust.error.message} />}
                  <Button
                    variant="primary"
                    disabled={trust.isPending}
                    onClick={() => trust.mutate()}
                  >
                    {trust.isPending ? (
                      <LoaderCircle size={15} className="spin" />
                    ) : (
                      <ShieldCheck size={15} />
                    )}
                    Trust project for this session
                  </Button>
                </div>
              </>
            )}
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
                  {watching ? <Eye size={14} /> : <EyeOff size={14} />}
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
            {active &&
              !sessionError &&
              (session.isPending || (session.data?.trusted && importsQuery.isPending)) && (
                <p className="notice" role="status">
                  {session.isPending ? 'Connecting to the local session…' : 'Looking for imports…'}
                </p>
              )}
            {noImports && (
              <>
                <Opening level={level(1)} title="No imports to inspect yet.">
                  ModuleLens reads <code>.ts</code> and <code>.js</code> files outside{' '}
                  <code>node_modules</code>, build folders and hidden folders, and found no import
                  with a fixed name.
                </Opening>
                <div className="hint">
                  <DiscoveryNotes list={importsQuery.data} />
                  <p>You can ask about one import in the terminal:</p>
                  <code className="command-line">
                    modulelens explain --file src/index.ts --import &lt;specifier&gt;{' '}
                    <span>--trust</span>
                  </code>
                </div>
              </>
            )}
            {selected && (
              <>
                <Opening
                  level={level(1)}
                  title={sentence.title}
                  aside={
                    <div className="ask" role="group" aria-label="Tools to ask">
                      <span aria-hidden="true">Ask</span>
                      {contexts.map((context) => {
                        const on = selectedContexts.includes(context);
                        return (
                          <button
                            key={context}
                            aria-pressed={on}
                            disabled={on && selectedContexts.length === 1}
                            title={
                              on && selectedContexts.length === 1
                                ? 'At least one tool has to be asked.'
                                : undefined
                            }
                            onClick={() => toggleContext(context)}
                          >
                            <span aria-hidden="true">{on ? '✓' : '+'}</span> {toolNames[context]}
                          </button>
                        );
                      })}
                    </div>
                  }
                >
                  {sentence.rest}
                </Opening>
                <Workbench
                  label="Imports"
                  searchLabel="Search imports"
                  placeholder="Find an import"
                  groups={groups}
                  filters={filters}
                  idOf={importId}
                  textOf={importText}
                  selected={selected.id}
                  onSelect={setSelectedId}
                  // Choosing an import in a local session runs the project's tools.
                  selectOnArrow={!live}
                  detailLabel="Selected import"
                  back="All imports"
                  level={level(2)}
                  above={
                    live && (
                      <div className="side-notes">
                        {missingSelection && (
                          <p role="status">
                            The import you chose is no longer in the project. Showing{' '}
                            <code>{selected.specifier}</code> instead.
                          </p>
                        )}
                        {importsQuery.isFetching && <p role="status">Looking for imports again…</p>}
                        <DiscoveryNotes list={importsQuery.data} />
                      </div>
                    )
                  }
                  row={(item) => (
                    <ImportRow item={item} report={reportFor(item)} asked={selectedContexts} />
                  )}
                >
                  <div aria-busy={busy}>
                    {cancelError && <Problem message={cancelError} />}
                    {analysisError && <Problem message={analysisError.message} />}
                    {currentTask?.status === 'cancelled' && report && (
                      <p className="notice" role="status">
                        Analysis cancelled. You see an earlier answer.
                      </p>
                    )}
                    {report ? (
                      <ReportAnswer
                        report={report}
                        base={2}
                        level={level}
                        actions={actions}
                        canSwitch
                        state={
                          lastResult && (
                            <span role="status">
                              <Tag tone={busy || !upToDate ? 'warn' : 'neutral'}>
                                {busy
                                  ? 'Asking again…'
                                  : !upToDate
                                    ? 'May be out of date'
                                    : watching
                                      ? 'Up to date'
                                      : `Asked at ${lastResult.time}`}
                              </Tag>
                            </span>
                          )
                        }
                        origin={
                          lastResult
                            ? `Your project, asked at ${lastResult.time} (request ${lastResult.revision + 1}${watching ? `, project state ${lastResult.generation}` : ''})`
                            : `Recorded from the bundled example project on ${recordedOn}`
                        }
                      />
                    ) : (
                      <div role="status">
                        <Answer
                          level={level(2)}
                          subject={about}
                          action={actions}
                          title={
                            busy
                              ? "Asking the project's tools…"
                              : currentTask?.status === 'cancelled'
                                ? 'Analysis cancelled.'
                                : 'The tools gave no answer for this import.'
                          }
                        >
                          {busy
                            ? 'This takes a moment, because each tool starts with your configuration.'
                            : 'Select Re-run to ask again.'}
                        </Answer>
                      </div>
                    )}
                  </div>
                </Workbench>
              </>
            )}
          </>
        )}
      </Workspace>
      <Footer className="app-footer">
        <span>Runs on your computer. Your source is not uploaded.</span>
        {!embedded && <CreatorCredit />}
      </Footer>
      <Modal
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="Export this answer"
        description="This is exactly what the file will contain. Paths and messages can be sensitive, so read it before you share it."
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
        title="Use your project"
        description="ModuleLens runs locally. Open a project from the terminal; the inspector will ask before running its installed tools."
      >
        <div role="region" aria-label="Command example" className="command-example" tabIndex={0}>
          npx @straumandi/modulelens open /path/to/project
          <br />
          npx @straumandi/modulelens open /path/to/project --trust --watch
        </div>
        <p className="dialog-note">
          Tested with TypeScript 5.9, 6.0 and 7.1, Vite 7.3, 8.3 and 8.4, and Node 22, 24 and 26.
          Add --watch to refresh results when source, config, package or lock files change. The
          setup guide also covers pnpm, Yarn, Bun, archives and source builds.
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
const recordedOn = new Date(examples.recordedAt || 0).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const plainAnswer = (o: Observation) =>
  o.status === 'resolved' ? (o.target ?? 'found') : statusWords[o.status].word;
const summary = (r: Report, canSwitch: boolean) => {
  const { title, why } = answer(r);
  return [
    `${r.specifier} in ${r.importer}:${r.line}`,
    title,
    why,
    r.observations.map((o) => `${toolNames[o.context]}: ${plainAnswer(o)}`).join('\n'),
    `Next: ${next(r, canSwitch)}`,
    'ModuleLens looked for the targets and did not load them.',
  ].join('\n\n');
};
function Problem({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="notice error-box" role="alert">
      <span>{message}</span>
      {children}
    </div>
  );
}
/** What discovery could not list, so a missing import is explained. */
function DiscoveryNotes({ list }: { list: ImportList | undefined }) {
  return (
    <>
      {list?.limited && (
        <p role="status">
          This project is large, so the list is not complete. You can ask about any import with{' '}
          <code>modulelens explain</code>.
        </p>
      )}
      {(list?.skippedCount ?? 0) > 0 && (
        <details>
          <summary>
            {plural(list?.skippedCount ?? 0, 'import or file', 'imports or files')} skipped
          </summary>
          <ul>
            {list?.skipped?.map((item, i) => (
              <li key={i}>
                {item.importer}:{item.line} · {item.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
const shortNames: Record<Context, string> = { typescript: 'TS', vite: 'Vite', node: 'Node' };
function MarkNames({ asked }: { asked: Context[] }) {
  return (
    <span className="marks" aria-hidden="true">
      {asked.map((context) => (
        <span key={context}>{shortNames[context]}</span>
      ))}
    </span>
  );
}
function ImportRow({
  item,
  report,
  asked,
}: {
  item: ImportItem;
  report: Report | undefined;
  asked: Context[];
}) {
  return (
    <>
      <code>{item.specifier}</code>
      {report ? (
        <span className="marks" aria-hidden="true">
          {asked.map((context) => {
            const o = report.observations.find((x) => x.context === context);
            const { mark, tone } = statusWords[o?.status ?? 'not_applicable'];
            return (
              <span key={context} className={tone}>
                {mark}
              </span>
            );
          })}
        </span>
      ) : (
        <span />
      )}
      <small>
        Line {item.line}
        {report && `: ${reason(report)}`}
      </small>
    </>
  );
}
/** The answer for one import: finding, what every tool said, next step, source, evidence. */
function ReportAnswer({
  report,
  base,
  level,
  actions,
  canSwitch,
  state,
  origin,
}: {
  report: Report;
  /** Heading level of the finding: 1 when it is the only answer on the page. */
  base: number;
  level: (n: number) => number;
  actions: ReactNode;
  canSwitch: boolean;
  state?: ReactNode;
  origin: string;
}) {
  const { title, why } = answer(report);
  return (
    <>
      <Answer
        level={level(base)}
        title={title}
        action={actions}
        subject={
          <>
            <code>
              {report.importer}:{report.line}
            </code>
            <span>
              imports <code>{report.specifier}</code>
            </span>
            {state}
          </>
        }
      >
        {why}
      </Answer>
      <Section level={level(base + 1)} title="What every tool answered">
        <table className="wb-table tools">
          <thead>
            <tr>
              <th scope="col">Tool</th>
              <th scope="col">Answer</th>
              <th scope="col">Decided by</th>
            </tr>
          </thead>
          <tbody>
            {report.observations.map((o) => (
              <tr key={o.context}>
                <th scope="row">
                  {toolNames[o.context]}
                  <small>
                    {o.version}
                    {untested(o) && ' · not tested'}
                  </small>
                </th>
                <td>
                  {o.status === 'resolved' ? (
                    <code>{o.target ?? 'found'}</code>
                  ) : (
                    <Tag tone={statusWords[o.status].tone}>{statusWords[o.status].word}</Tag>
                  )}
                </td>
                <td>{decidedBy(o)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Next>{next(report, canSwitch)}</Next>
      {report.source.length > 0 && (
        <Section level={level(base + 1)} title={<code>{report.importer}</code>}>
          <div className="code-block" tabIndex={0} role="region" aria-label="Source excerpt">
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
        </Section>
      )}
      <Section level={level(base + 1)} title="Everything the tools recorded">
        {report.observations.map((o) => (
          <Evidence key={o.context} observation={o} />
        ))}
      </Section>
      <details className="wb-more">
        <summary>Where this comes from, and its limits</summary>
        <dl className="wb-facts">
          <dt>Read from</dt>
          <dd>{origin}</dd>
          <dt>Rule</dt>
          <dd>
            <code>{report.finding.ruleId}</code>
          </dd>
          <dt>Not checked</dt>
          <dd>
            Whether the module loads, what it exports, production builds and server-side rendering
            in Vite.
          </dd>
        </dl>
      </details>
    </>
  );
}
/** The evidence can also hold a note about the Node runtime of another tool. */
const untested = (o: Observation) =>
  o.evidence.some(
    (e) =>
      e.label === 'Unverified version' &&
      e.value.includes(` ${o.version.replace(/^v/, '')} was not tested`),
  );
function Evidence({ observation: o }: { observation: Observation }) {
  const name = toolNames[o.context];
  const facts = o.evidence.filter((e) => e.kind !== 'trace');
  const trace = o.evidence.filter((e) => e.kind === 'trace');
  return (
    <details className="evidence">
      <summary>
        {name}
        <span>
          {plural(facts.length, 'fact', 'facts')}
          {trace.length > 0 && ` and a trace of ${plural(trace.length, 'line', 'lines')}`}
        </span>
      </summary>
      <dl className="wb-facts">
        {facts.map((e, i) => (
          <div key={i}>
            <dt>{e.label}</dt>
            <dd>
              {e.value.includes('\n') ? (
                <pre tabIndex={0} role="region" aria-label={`${name}: ${e.label}`}>
                  {e.value}
                </pre>
              ) : (
                e.value
              )}
            </dd>
          </div>
        ))}
      </dl>
      {trace.length > 0 && (
        <pre tabIndex={0} role="region" aria-label={`${name}: compiler trace`}>
          {trace.map((e) => e.value).join('\n')}
        </pre>
      )}
    </details>
  );
}
