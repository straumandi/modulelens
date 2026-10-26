import type { ChildProcess } from 'node:child_process';
export function startServer(
  trusted?: boolean,
  env?: NodeJS.ProcessEnv,
  project?: string,
  args?: string[],
): Promise<{
  url: string;
  origin: string;
  token: string;
  child: ChildProcess;
  close: () => boolean;
}>;
export const workspace: string;
export const binary: string;
