import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  try {
    const envPath = path.join(process.cwd(), '.env.local');
    const envFile = await fs.readFile(envPath, 'utf8');
    for (const line of envFile.replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
}

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require')
    ? { rejectUnauthorized: false }
    : undefined,
});

async function main() {
  await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      display_name TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
      collection_data JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    ALTER TABLE app_users
      ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user',
      ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS collection_data JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS password_hash TEXT,
      ADD COLUMN IF NOT EXISTS display_name TEXT
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS justtcg_cache (
      cache_key TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_justtcg_cache_fetched_at
    ON justtcg_cache(fetched_at DESC)
  `);

  const usersPath = path.join(process.cwd(), 'data', 'users.json');
  const users = JSON.parse((await fs.readFile(usersPath, 'utf8')).replace(/^\uFEFF/, ''));

  for (const user of users) {
    let displayName = String(user.displayName ?? '').normalize('NFC');
    if (/[ÃÄÅÂâ�]/.test(displayName)) {
      const repaired = Buffer.from(displayName, 'latin1').toString('utf8');
      if (!repaired.includes('\uFFFD')) displayName = repaired.normalize('NFC');
    }
    await pool.query(
      `INSERT INTO app_users
       (id, email, username, password_hash, display_name, role, is_blocked, collection_data, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO UPDATE SET
         email = EXCLUDED.email,
         username = EXCLUDED.username,
         password_hash = EXCLUDED.password_hash,
         display_name = EXCLUDED.display_name,
         role = EXCLUDED.role,
         is_blocked = EXCLUDED.is_blocked,
         collection_data = EXCLUDED.collection_data,
         created_at = EXCLUDED.created_at`,
      [
        user.id,
        user.email,
        user.username,
        user.passwordHash ?? '',
        displayName,
        user.role ?? 'user',
        user.isBlocked ?? false,
        JSON.stringify(user.collection ?? []),
        user.createdAt,
      ],
    );
  }

  const sessionsPath = path.join(process.cwd(), 'data', 'sessions.json');
  try {
    const parsedSessions = JSON.parse((await fs.readFile(sessionsPath, 'utf8')).replace(/^\uFEFF/, ''));
    const sessions = Array.isArray(parsedSessions) ? parsedSessions : parsedSessions.value;
    await pool.query('DELETE FROM auth_sessions');
    for (const session of sessions) {
      await pool.query(
        `INSERT INTO auth_sessions (token_hash, user_id, expires_at)
         SELECT $1, id, $3 FROM app_users WHERE id=$2
         ON CONFLICT (token_hash) DO NOTHING`,
        [session.tokenHash, session.userId, session.expiresAt],
      );
    }
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }

  console.log(`Migrated ${users.length} users to PostgreSQL.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
