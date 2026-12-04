declare module "pg" {
  export class Client {
    constructor(config: {
      connectionString: string;
      connectionTimeoutMillis: number;
      query_timeout: number;
    });
    connect(): Promise<void>;
    query(sql: string): Promise<unknown>;
    on(event: "error", listener: (error: Error) => void): this;
    end(): Promise<void>;
  }
}
