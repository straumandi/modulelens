import type { ChildProcess } from 'node:child_process';
export function startServer(trusted?: boolean): Promise<{
  url: string;
  origin: string;
  token: string;
  child: ChildProcess;
  close: () => boolean;
}>;
