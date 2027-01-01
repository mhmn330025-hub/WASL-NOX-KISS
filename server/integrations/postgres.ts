// PostgreSQL Integration Readiness Adapter (No active DB driver or production secrets bundled)

export interface PostgresIntegrationConfig {
  configured: boolean;
  sslEnabled: boolean;
  poolMin: number;
  poolMax: number;
  connectionPreview: string;
}

export interface PostgresQueryHealth {
  adapter: 'postgres';
  status: 'ready_for_connection' | 'not_configured';
  schemaMigrationFile: string;
  sslEnabled: boolean;
}

export function getPostgresIntegrationConfig(
  env: Record<string, string | undefined> = process.env,
): PostgresIntegrationConfig {
  const rawUrl = (env.DATABASE_URL || '').trim();
  const sslEnabled = env.PG_SSL !== 'false';
  const poolMin = Math.max(1, Number(env.PG_POOL_MIN) || 2);
  const poolMax = Math.max(poolMin, Number(env.PG_POOL_MAX) || 20);

  let connectionPreview = 'unconfigured';
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      connectionPreview = `${parsed.protocol}//${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`;
    } catch {
      connectionPreview = 'invalid_dsn_format';
    }
  }

  return {
    configured: Boolean(rawUrl && connectionPreview !== 'invalid_dsn_format'),
    sslEnabled,
    poolMin,
    poolMax,
    connectionPreview,
  };
}

export function getPostgresReadinessStatus(
  env: Record<string, string | undefined> = process.env,
): PostgresQueryHealth {
  const cfg = getPostgresIntegrationConfig(env);
  return {
    adapter: 'postgres',
    status: cfg.configured ? 'ready_for_connection' : 'not_configured',
    schemaMigrationFile: 'database/migrations/001_initial_schema.sql',
    sslEnabled: cfg.sslEnabled,
  };
}
