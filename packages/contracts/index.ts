export type ContextKey = 'typescript' | 'vite' | 'node';
export type ResolverStatus =
  | 'resolved'
  | 'unresolved'
  | 'unsupported'
  | 'not_applicable'
  | 'failed';
export interface Evidence {
  label: string;
  value: string;
  kind: string;
}
export interface Observation {
  context: ContextKey;
  version: string;
  status: ResolverStatus;
  target: string | null;
  packageName: string | null;
  evidence: Evidence[];
}
export interface SourceLine {
  line: number;
  text: string;
}
export interface Finding {
  ruleId: string;
  severity: 'success' | 'warning' | 'info';
  title: string;
  description: string;
  nextStep: string;
  confidence: string;
}
export interface Report {
  schemaVersion: 1;
  id: string;
  projectName: string;
  importer: string;
  specifier: string;
  line: number;
  source: SourceLine[];
  observations: Observation[];
  finding: Finding;
}
export interface ImportItem {
  id: string;
  importer: string;
  specifier: string;
  line: number;
}
export interface RecordedExamples {
  provenance: string;
  recordedAt: string;
  imports: ImportItem[];
  reports: Report[];
}
export interface Session {
  projectName: string;
  trusted: boolean;
  version: string;
  preview: boolean;
}
