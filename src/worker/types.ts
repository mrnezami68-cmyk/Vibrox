import type { SessionRow, UserRow } from './db/access';

export interface Env {
  DB: D1Database;
  PROJECT_ROOM: DurableObjectNamespace;
  ASSETS: Fetcher;
}

export type AuthVars = {
  user: UserRow;
  session: SessionRow;
  rawToken: string;
};

export type AppEnv = { Bindings: Env; Variables: AuthVars };
