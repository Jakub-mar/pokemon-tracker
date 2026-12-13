import crypto from 'crypto';
import { db } from '@/lib/db';

export function getJustTcgCacheKey(namespace: string, value: unknown) {
  const serialized = JSON.stringify(value);
  return `${namespace}:${crypto.createHash('sha256').update(serialized).digest('hex')}`;
}

export async function readJustTcgCache<T>(
  namespace: string,
  value: unknown,
  maxAgeSeconds: number,
): Promise<T | null> {
  const result = await db.query<{ payload: T }>(
    `SELECT payload
     FROM justtcg_cache
     WHERE cache_key=$1
       AND fetched_at >= NOW() - ($2 * INTERVAL '1 second')`,
    [getJustTcgCacheKey(namespace, value), maxAgeSeconds],
  );
  return result.rows[0]?.payload ?? null;
}

export async function writeJustTcgCache(
  namespace: string,
  value: unknown,
  payload: unknown,
) {
  await db.query(
    `INSERT INTO justtcg_cache (cache_key, payload, fetched_at)
     VALUES ($1,$2,NOW())
     ON CONFLICT (cache_key) DO UPDATE
     SET payload=EXCLUDED.payload, fetched_at=EXCLUDED.fetched_at`,
    [getJustTcgCacheKey(namespace, value), JSON.stringify(payload)],
  );
}
