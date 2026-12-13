import crypto from 'crypto';
import { db } from '@/lib/db';

type StoredSession = {
  tokenHash: string;
  userId: string;
  expiresAt: string;
};

export const AUTH_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createAuthSession(userId: string) {
  const expiresAt = new Date(Date.now() + AUTH_SESSION_MAX_AGE_SECONDS * 1000).toISOString();
  const token = crypto.randomBytes(32).toString('hex');
  await db.query(
    `INSERT INTO auth_sessions (token_hash, user_id, expires_at)
     VALUES ($1,$2,$3)`,
    [hashToken(token), userId, expiresAt],
  );
  return { token, expiresAt };
}

export async function findAuthSession(token: string) {
  const result = await db.query<{ token_hash: string; user_id: string; expires_at: string }>(
    `SELECT token_hash, user_id, expires_at FROM auth_sessions
     WHERE token_hash=$1 AND expires_at > NOW()`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  return row ? { tokenHash: row.token_hash, userId: row.user_id, expiresAt: row.expires_at } satisfies StoredSession : null;
}

export async function deleteAuthSession(token: string) {
  await db.query('DELETE FROM auth_sessions WHERE token_hash=$1', [hashToken(token)]);
}

export async function deleteAuthSessionsForUser(userId: string) {
  await db.query('DELETE FROM auth_sessions WHERE user_id=$1', [userId]);
}

export async function deleteOtherAuthSessions(userId: string, currentToken: string) {
  await db.query(
    'DELETE FROM auth_sessions WHERE user_id=$1 AND token_hash<>$2',
    [userId, hashToken(currentToken)],
  );
}
