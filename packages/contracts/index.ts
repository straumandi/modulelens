// Browser-side contracts. Types and validators are generated from the canonical Rust JSON
// Schemas by `pnpm contracts:generate`; this module only turns validation into typed values
// or actionable errors. Validate every payload once at the boundary, then use the types.
import { ContractError } from './response.mjs';
import type {
  AnalysisTask,
  ApiError,
  ImportList,
  RecordedExamples,
  Report,
  SessionInfo,
  TrustGranted,
  WatchStatus,
} from './generated/types';
import {
  type Validator,
  validateAnalysisTask,
  validateApiError,
  validateImportList,
  validateRecordedExamples,
  validateReport,
  validateSessionInfo,
  validateTrustGranted,
  validateWatchStatus,
} from './generated/validators.js';

export type * from './generated/types';

export const REPORT_SCHEMA_VERSION = 1;

export { ContractError } from './response.mjs';

function parse<T>(validator: Validator<T>, subject: string, data: unknown): T {
  if (validator(data)) return data;
  const issue = validator.errors?.[0];
  const where = issue
    ? ` at ${issue.instancePath || 'the top level'} (${issue.message ?? 'invalid'})`
    : '';
  throw new ContractError(
    `${subject} did not match the expected format${where}. Use the same ModuleLens version for the CLI and this page.`,
  );
}

export function parseReport(data: unknown, subject = 'The report'): Report {
  if (
    typeof data === 'object' &&
    data !== null &&
    'schemaVersion' in data &&
    data.schemaVersion !== REPORT_SCHEMA_VERSION
  ) {
    throw new ContractError(
      `${subject} uses report format ${JSON.stringify(data.schemaVersion)}. This ModuleLens build reads format ${REPORT_SCHEMA_VERSION} only.`,
    );
  }
  const report = parse(validateReport, subject, data);
  // JSON Schema cannot express unique contexts; the Rust reader rejects duplicates too.
  const contexts = report.observations.map((o) => o.context);
  if (new Set(contexts).size !== contexts.length) {
    throw new ContractError(`${subject} contains the same resolver context twice.`);
  }
  return report;
}
export const parseSessionInfo = (data: unknown): SessionInfo =>
  parse(validateSessionInfo, 'The local session response', data);
export const parseTrustGranted = (data: unknown): TrustGranted =>
  parse(validateTrustGranted, 'The trust response', data);
export const parseImportList = (data: unknown): ImportList =>
  parse(validateImportList, 'The import list', data);
export function parseAnalysisTask(data: unknown): AnalysisTask {
  // A completed analysis carries a report; check it first for a precise version message.
  if (typeof data === 'object' && data !== null && 'report' in data) {
    parseReport(data.report, 'The analysis report');
  }
  return parse(validateAnalysisTask, 'The analysis response', data);
}
export const parseWatchStatus = (data: unknown): WatchStatus =>
  parse(validateWatchStatus, 'The watch status', data);
export const parseRecordedExamples = (data: unknown): RecordedExamples =>
  parse(validateRecordedExamples, 'The recorded example', data);
/** Error bodies are optional context; a malformed one yields null rather than a second error. */
export const apiErrorMessage = (data: unknown): string | null =>
  validateApiError(data) ? (data satisfies ApiError).error : null;
