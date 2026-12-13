type TcgplayerProduct = {
  productId?: unknown;
  name?: unknown;
};

type TcgplayerResponse = {
  success?: unknown;
  results?: unknown;
};

type TcgplayerPriceResult = {
  productId?: unknown;
  lowPrice?: unknown;
  midPrice?: unknown;
  highPrice?: unknown;
  marketPrice?: unknown;
  directLowPrice?: unknown;
};

export type TcgplayerMarketPrice = {
  productId: string;
  marketPrice: number | null;
  lowPrice: number | null;
  midPrice: number | null;
  highPrice: number | null;
};

type TcgplayerCredentials = {
  publicKey: string;
  privateKey: string;
};

export class TcgplayerApiError extends Error {
  constructor(message: string) {
    super(message);
  }
}

const apiBase = 'https://api.tcgplayer.com/v1.39.0';
const productLookupCache = new Map<string, { productId: string; expiresAt: number }>();
let accessTokenCache: { value: string; expiresAt: number } | null = null;

function getCredentials(): TcgplayerCredentials | null {
  const publicKey = process.env.TCGPLAYER_PUBLIC_KEY?.trim();
  const privateKey = process.env.TCGPLAYER_PRIVATE_KEY?.trim();
  if (!publicKey && !privateKey) return null;
  if (!publicKey || !privateKey) {
    throw new TcgplayerApiError('Nastav obě proměnné TCGPLAYER_PUBLIC_KEY a TCGPLAYER_PRIVATE_KEY.');
  }
  return { publicKey, privateKey };
}

function asString(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[★☆*]/g, 'star').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

function normalizeCardNumber(value: string) {
  return normalize(value.split('/')[0]).replace(/^0+(?=\d)/, '');
}

async function getAccessToken(credentials: TcgplayerCredentials) {
  if (accessTokenCache && accessTokenCache.expiresAt > Date.now() + 60_000) {
    return accessTokenCache.value;
  }

  let response: Response;
  try {
    response = await fetch('https://api.tcgplayer.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: credentials.publicKey,
        client_secret: credentials.privateKey,
      }),
      cache: 'no-store',
    });
  } catch {
    throw new TcgplayerApiError('TCGplayer API se nepodařilo kontaktovat.');
  }

  if (!response.ok) {
    throw new TcgplayerApiError('TCGplayer odmítl API přístupové údaje.');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new TcgplayerApiError('TCGplayer vrátil neplatnou odpověď při ověřování.');
  }

  if (
    !payload
    || typeof payload !== 'object'
    || !('access_token' in payload)
    || typeof payload.access_token !== 'string'
  ) {
    throw new TcgplayerApiError('TCGplayer nevrátil přístupový token.');
  }

  const expiresIn = 'expires_in' in payload && typeof payload.expires_in === 'number'
    ? payload.expires_in
    : 3600;
  accessTokenCache = {
    value: payload.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
  };
  return accessTokenCache.value;
}

async function readApiResponse(response: Response) {
  if (!response.ok) {
    throw new TcgplayerApiError(
      response.status === 401 || response.status === 403
        ? 'TCGplayer odmítl API přístupové údaje.'
        : response.status === 429
          ? 'TCGplayer omezil počet požadavků.'
          : `TCGplayer vrátil chybu (${response.status}).`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new TcgplayerApiError('TCGplayer vrátil neplatná produktová data.');
  }

  if (
    !payload
    || typeof payload !== 'object'
    || !('success' in payload)
    || payload.success !== true
  ) {
    throw new TcgplayerApiError('TCGplayer požadavek nedokončil.');
  }

  return payload as TcgplayerResponse;
}

async function searchProducts(token: string, searchTerm: string, setName?: string) {
  const filters = [{ name: 'ProductName', values: [searchTerm] }];
  if (setName) filters.push({ name: 'SetName', values: [setName] });

  let response: Response;
  try {
    response = await fetch(`${apiBase}/catalog/categories/3/search`, {
      method: 'POST',
      headers: {
        Authorization: `bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        limit: 50,
        offset: 0,
        filters,
      }),
      cache: 'no-store',
    });
  } catch {
    throw new TcgplayerApiError('Vyhledávání v TCGplayeru se nezdařilo.');
  }

  const payload = await readApiResponse(response);
  return Array.isArray(payload.results)
    ? payload.results.filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0)
    : [];
}

async function getProducts(token: string, ids: number[]) {
  let response: Response;
  try {
    response = await fetch(`${apiBase}/catalog/products/${ids.join(',')}`, {
      headers: { Authorization: `bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    throw new TcgplayerApiError('Detail produktu z TCGplayeru se nepodařilo načíst.');
  }

  const payload = await readApiResponse(response);
  return Array.isArray(payload.results) ? payload.results as TcgplayerProduct[] : [];
}

function findProduct(products: TcgplayerProduct[], name: string, number: string) {
  const requestedNumber = normalizeCardNumber(number);
  const normalizedName = normalize(name);
  const namedProducts = (candidates: TcgplayerProduct[]) => candidates.filter((product) => {
    const productName = normalize(asString(product.name));
    return productName.includes(normalizedName) || normalizedName.includes(productName);
  });
  const numberedProducts = products.filter((product) => {
    const tokens = asString(product.name).toLowerCase().match(/[a-z0-9]+/g) ?? [];
    return tokens.some((token) => normalizeCardNumber(token) === requestedNumber);
  });

  const candidates = namedProducts(numberedProducts.length ? numberedProducts : products);
  if (candidates.length === 1) return candidates[0];
  return undefined;
}

export async function findTcgplayerProductId(name: string, setName: string, number: string) {
  const credentials = getCredentials();
  if (!credentials) return null;

  const cacheKey = `${normalize(name)}:${normalize(setName)}:${normalizeCardNumber(number)}`;
  const cachedProduct = productLookupCache.get(cacheKey);
  if (cachedProduct && cachedProduct.expiresAt > Date.now()) return cachedProduct.productId;

  const token = await getAccessToken(credentials);
  const normalizedSearchName = name.replace(/[★☆*]/g, 'Star').trim();
  const searchTerms = Array.from(new Set([
    normalizedSearchName,
    ...(normalizedSearchName.match(/[a-z0-9]+/gi) ?? []).filter((term) => term.length >= 3),
  ])).slice(0, 3);

  for (const searchTerm of searchTerms) {
    for (const searchSetName of [setName, undefined]) {
      const productIds = await searchProducts(token, searchTerm, searchSetName);
      if (!productIds.length) continue;

      const products = await getProducts(token, productIds);
      const product = findProduct(products, name, number);
      const productId = product?.productId;
      if (typeof productId !== 'number' && typeof productId !== 'string') continue;

      const result = String(productId);
      productLookupCache.set(cacheKey, { productId: result, expiresAt: Date.now() + 86_400_000 });
      return result;
    }
  }

  return null;
}

function findBoxProduct(products: TcgplayerProduct[], name: string, setName: string) {
  const normalizedName = normalize(name);
  const normalizedSet = normalize(setName);
  const exact = products.find((product) => {
    const productName = normalize(asString(product.name));
    return productName === normalizedName
      || (normalizedSet && productName.includes(normalizedSet) && productName.includes(normalizedName));
  });
  if (exact) return exact;

  return products.find((product) => {
    const productName = normalize(asString(product.name));
    return productName.includes(normalizedName) || normalizedName.includes(productName);
  });
}

function asPrice(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export async function findTcgplayerBoxMarketPrice(name: string, setName: string): Promise<TcgplayerMarketPrice | null> {
  const credentials = getCredentials();
  if (!credentials) return null;

  const cacheKey = `box:${normalize(name)}:${normalize(setName)}`;
  const cachedProduct = productLookupCache.get(cacheKey);
  let productId = cachedProduct && cachedProduct.expiresAt > Date.now()
    ? cachedProduct.productId
    : null;

  if (!productId) {
    const token = await getAccessToken(credentials);
    const searchTerms = Array.from(new Set([name, setName])).filter(Boolean).slice(0, 2);

    for (const searchTerm of searchTerms) {
      const productIds = await searchProducts(token, searchTerm, setName);
      if (!productIds.length) continue;
      const products = await getProducts(token, productIds);
      const product = findBoxProduct(products, name, setName);
      const resolvedId = product?.productId;
      if (typeof resolvedId === 'number' || typeof resolvedId === 'string') {
        productId = String(resolvedId);
        productLookupCache.set(cacheKey, { productId, expiresAt: Date.now() + 86_400_000 });
        break;
      }
    }
  }

  if (!productId) return null;

  const token = await getAccessToken(credentials);
  let response: Response;
  try {
    response = await fetch(`${apiBase}/pricing/product/${productId}`, {
      headers: { Authorization: `bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    throw new TcgplayerApiError('TCGplayer cenová služba se nepodařila kontaktovat.');
  }

  const payload = await readApiResponse(response);
  const results = Array.isArray(payload.results) ? payload.results as TcgplayerPriceResult[] : [];
  const result = results.find((item) => String(item.productId ?? productId) === productId);
  if (!result) return null;

  return {
    productId,
    marketPrice: asPrice(result.marketPrice),
    lowPrice: asPrice(result.lowPrice),
    midPrice: asPrice(result.midPrice),
    highPrice: asPrice(result.highPrice),
  };
}
