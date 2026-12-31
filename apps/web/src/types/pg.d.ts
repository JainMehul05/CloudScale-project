declare module "pg" {
  import type { ConnectionOptions } from "node:tls";

  export interface ClientConfig {
    connectionString?: string;
    host?: string;
    port?: number;
    user?: string;
    password?: string;
    database?: string;
    ssl?: ConnectionOptions;
    connectionTimeoutMillis: number;
    query_timeout: number;
  }

  export class Client {
    constructor(config: ClientConfig);
    connect(): Promise<void>;
    query(sql: string): Promise<unknown>;
    on(event: "error", listener: (error: Error) => void): this;
    end(): Promise<void>;
  }
}
