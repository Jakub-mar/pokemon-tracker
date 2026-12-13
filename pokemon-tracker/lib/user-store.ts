import crypto from 'crypto';
import { db } from '@/lib/db';
import type { CollectionItem } from '@/types/collection';
import type { PokemonCard } from '@/types/pokemon';

export type StoredUser = {
  id: string;
  username: string;
  email: string;
  passwordHash?: string;
  displayName: string;
  role: 'admin' | 'user';
  isBlocked?: boolean;
  createdAt: string;
  collection?: CollectionItem[];
};

type UserRow = {
  id: string;
  username: string;
  email: string;
  password_hash: string | null;
  display_name: string | null;
  role: 'admin' | 'user';
  is_blocked: boolean;
  created_at: string | Date;
  collection_data: CollectionItem[];
};

export function repairTextEncoding(value: string): string {
  const normalized = value.normalize('NFC');
  if (!/[ÃÄÅÂâ�]/.test(normalized)) return normalized;

  const repaired = Buffer.from(normalized, 'latin1').toString('utf8');
  return repaired.includes('\uFFFD') ? normalized : repaired.normalize('NFC');
}

function toStoredUser(row: UserRow): StoredUser {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash || undefined,
    displayName: repairTextEncoding(row.display_name || row.username),
    role: row.role,
    isBlocked: row.is_blocked,
    createdAt: new Date(row.created_at).toISOString(),
    collection: Array.isArray(row.collection_data) ? row.collection_data : [],
  };
}

export async function readUsers(): Promise<StoredUser[]> {
  const result = await db.query<UserRow>(
    'SELECT id, username, email, password_hash, display_name, role, is_blocked, created_at, collection_data FROM app_users ORDER BY created_at',
  );
  return result.rows.map(toStoredUser);
}

export async function writeUsers(users: StoredUser[]) {
  for (const user of users) {
    await db.query(
      `UPDATE app_users SET username=$2, email=$3, password_hash=$4, display_name=$5,
       role=$6, is_blocked=$7, collection_data=$8 WHERE id=$1`,
      [
        user.id,
        user.username,
        user.email,
        user.passwordHash ?? null,
        repairTextEncoding(user.displayName),
        user.role,
        user.isBlocked ?? false,
        JSON.stringify(user.collection ?? []),
      ],
    );
  }
}

export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function passwordsMatch(password: string, passwordHash: string) {
  if (passwordHash.startsWith('scrypt$')) {
    const [, salt, storedHash] = passwordHash.split('$');
    if (!salt || !storedHash) return false;
    const actualHash = crypto.scryptSync(password, salt, 64);
    const expectedHash = Buffer.from(storedHash, 'hex');
    return actualHash.length === expectedHash.length && crypto.timingSafeEqual(actualHash, expectedHash);
  }
  const actualHash = crypto.createHash('sha256').update(password).digest();
  const expectedHash = Buffer.from(passwordHash, 'hex');
  return actualHash.length === expectedHash.length && crypto.timingSafeEqual(actualHash, expectedHash);
}

export async function findUserByEmail(email: string) {
  const result = await db.query<UserRow>(
    'SELECT * FROM app_users WHERE lower(email)=lower($1)',
    [email],
  );
  return result.rows[0] ? toStoredUser(result.rows[0]) : undefined;
}

export async function findUserByUsername(username: string) {
  const result = await db.query<UserRow>(
    'SELECT * FROM app_users WHERE lower(username)=lower($1)',
    [username],
  );
  return result.rows[0] ? toStoredUser(result.rows[0]) : undefined;
}

export async function findUserById(id: string) {
  const result = await db.query<UserRow>('SELECT * FROM app_users WHERE id=$1', [id]);
  return result.rows[0] ? toStoredUser(result.rows[0]) : undefined;
}

export async function updateUserDisplayName(id: string, displayName: string) {
  const result = await db.query<UserRow>(
    `UPDATE app_users SET display_name=$2 WHERE id=$1
     RETURNING id, username, email, password_hash, display_name, role, is_blocked, created_at, collection_data`,
    [id, repairTextEncoding(displayName)],
  );
  if (!result.rows[0]) throw new Error('Uživatelský účet nebyl nalezen.');
  return toStoredUser(result.rows[0]);
}

export async function getUserCollection(id: string) {
  const result = await db.query<{ collection_data: CollectionItem[] }>(
    'SELECT collection_data FROM app_users WHERE id=$1',
    [id],
  );
  if (!result.rows[0]) throw new Error('Uživatelský účet nebyl nalezen.');
  return Array.isArray(result.rows[0].collection_data) ? result.rows[0].collection_data : [];
}

async function updateCollection(id: string, collection: CollectionItem[]) {
  const result = await db.query<UserRow>(
    `UPDATE app_users SET collection_data=$2 WHERE id=$1
     RETURNING id, username, email, password_hash, display_name, role, is_blocked, created_at, collection_data`,
    [id, JSON.stringify(collection)],
  );
  if (!result.rows[0]) throw new Error('Uživatelský účet nebyl nalezen.');
  return toStoredUser(result.rows[0]);
}

export async function addCollectionItem(id: string, item: CollectionItem) {
  const collection = await getUserCollection(id);
  return updateCollection(id, [...collection, item]);
}

export async function updateCollectionItem(
  id: string,
  itemId: string,
  changes: Partial<Pick<CollectionItem, 'quantity' | 'purchasePrice' | 'currentPrice' | 'product'>>,
) {
  const collection = await getUserCollection(id);
  const item = collection.find((collectionItem) => collectionItem.id === itemId);
  if (!item) throw new Error('Položka sbírky nebyla nalezena.');
  Object.assign(item, changes);
  return updateCollection(id, collection);
}

export async function deleteCollectionItem(id: string, itemId: string) {
  const collection = await getUserCollection(id);
  if (!collection.some((item) => item.id === itemId)) throw new Error('Položka sbírky nebyla nalezena.');
  return updateCollection(id, collection.filter((item) => item.id !== itemId));
}

export async function updateCollectionMarketPrices(
  id: string,
  prices: Map<string, { card: PokemonCard; price: number | null; updatedAt: string }>,
  boxPrices: Map<string, { box: import('@/types/box').PokemonBox; price: number | null; updatedAt: string }> = new Map(),
) {
  const collection = await getUserCollection(id);
  let hasChanges = false;
  for (const item of collection) {
    if (item.product.type === 'card') {
      const updatedPrice = prices.get(`${item.product.card.id}:${item.product.variant}`);
      if (updatedPrice && (
        item.currentPrice !== updatedPrice.price ||
        item.priceUpdatedAt !== updatedPrice.updatedAt ||
        JSON.stringify(item.product.card) !== JSON.stringify(updatedPrice.card)
      )) {
        item.product.card = updatedPrice.card;
        item.currentPrice = updatedPrice.price;
        item.priceUpdatedAt = updatedPrice.updatedAt;
        hasChanges = true;
      }
    } else {
      const updatedPrice = boxPrices.get(item.product.box.id);
      if (updatedPrice && (
        item.currentPrice !== updatedPrice.price ||
        item.priceUpdatedAt !== updatedPrice.updatedAt ||
        JSON.stringify(item.product.box) !== JSON.stringify(updatedPrice.box)
      )) {
        item.product.box = updatedPrice.box;
        item.currentPrice = updatedPrice.price;
        item.priceUpdatedAt = updatedPrice.updatedAt;
        hasChanges = true;
      }
    }
  }
  return hasChanges ? updateCollection(id, collection) : findUserById(id) as Promise<StoredUser>;
}

export async function updateUserPassword(id: string, currentPassword: string, newPassword: string) {
  const user = await findUserById(id);
  if (!user) throw new Error('Uživatelský účet nebyl nalezen.');
  if (!user.passwordHash) throw new Error('Tento účet používá přihlášení přes Google a nemá nastavené heslo.');
  if (!passwordsMatch(currentPassword, user.passwordHash)) throw new Error('Současné heslo není správné.');
  await db.query('UPDATE app_users SET password_hash=$2 WHERE id=$1', [id, hashPassword(newPassword)]);
}

export async function updateManagedUser(
  id: string,
  actingAdminId: string,
  changes: { displayName?: string; role?: 'admin' | 'user'; isBlocked?: boolean },
) {
  const user = await findUserById(id);
  if (!user) throw new Error('Uživatel nebyl nalezen.');
  if (id === actingAdminId && (changes.role === 'user' || changes.isBlocked === true)) {
    throw new Error('Svůj vlastní účet nemůžeš zablokovat ani odebrat mu roli admina.');
  }
  if (user.role === 'admin' && changes.role === 'user') {
    const result = await db.query<{ count: string }>("SELECT count(*) FROM app_users WHERE role='admin'");
    if (Number(result.rows[0].count) <= 1) throw new Error('V systému musí zůstat alespoň jeden admin.');
  }
  await db.query(
    `UPDATE app_users SET
      display_name=COALESCE($2, display_name),
      role=COALESCE($3, role),
      is_blocked=COALESCE($4, is_blocked)
     WHERE id=$1`,
    [id, changes.displayName ? repairTextEncoding(changes.displayName) : null, changes.role ?? null, changes.isBlocked ?? null],
  );
  return findUserById(id) as Promise<StoredUser>;
}

export async function deleteManagedUser(id: string, actingAdminId: string) {
  const user = await findUserById(id);
  if (!user) throw new Error('Uživatel nebyl nalezen.');
  if (id === actingAdminId) throw new Error('Svůj vlastní účet nemůžeš smazat.');
  if (user.role === 'admin') {
    const result = await db.query<{ count: string }>("SELECT count(*) FROM app_users WHERE role='admin'");
    if (Number(result.rows[0].count) <= 1) throw new Error('V systému musí zůstat alespoň jeden admin.');
  }
  await db.query('DELETE FROM app_users WHERE id=$1', [id]);
  return user;
}

export async function createUser(input: { username: string; email: string; password: string }) {
  const id = crypto.randomUUID();
  const result = await db.query<UserRow>(
    `INSERT INTO app_users (id, email, username, password_hash, display_name, role, is_blocked)
     VALUES ($1,$2,$3,$4,$5,'user',false)
     RETURNING *`,
    [id, input.email.trim(), input.username.trim(), hashPassword(input.password), repairTextEncoding(input.username.trim())],
  );
  return toStoredUser(result.rows[0]);
}

export async function findOrCreateGoogleUser(input: { email: string; name?: string }) {
  const existing = await findUserByEmail(input.email);
  if (existing) {
    if (existing.isBlocked) throw new Error('Tento účet byl zablokován.');
    return existing;
  }
  const displayName = repairTextEncoding(input.name?.trim() || input.email.split('@')[0]).slice(0, 60);
  let username = (input.name || input.email.split('@')[0])
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'google-user';
  while (await findUserByUsername(username)) {
    username = `${username.slice(0, 28)}-2`;
  }
  const result = await db.query<UserRow>(
    `INSERT INTO app_users (id, email, username, password_hash, display_name, role, is_blocked)
     VALUES ($1,$2,$3,NULL,$4,'user',false) RETURNING *`,
    [crypto.randomUUID(), input.email, username, displayName],
  );
  return toStoredUser(result.rows[0]);
}

export async function verifyUserLogin(email: string, password: string) {
  const user = await findUserByEmail(email);
  if (!user) throw new Error('Uživatel neexistuje.');
  if (user.isBlocked) throw new Error('Tento účet byl zablokován.');
  if (!user.passwordHash) throw new Error('Tento účet používá přihlášení přes Google.');
  if (!passwordsMatch(password, user.passwordHash)) throw new Error('Nesprávné heslo.');
  return user;
}
