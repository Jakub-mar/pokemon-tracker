import type { PokemonBox } from '@/types/box';

type TcggoProduct = {
  id?: unknown;
  name?: unknown;
  lang?: unknown;
  image?: unknown;
  tcggo_url?: unknown;
  links?: unknown;
  type?: unknown;
  episode?: unknown;
  prices?: unknown;
};

export class TcggoApiError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

const apiBase = 'https://cardmarket-api-tcg.p.rapidapi.com/pokemon/products/search';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function asPrice(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function getEpisode(product: TcggoProduct) {
  return isRecord(product.episode) ? product.episode : {};
}

function isEnglish(product: TcggoProduct) {
  const episode = getEpisode(product);
  const language = asString(product.lang || episode.lang).toLowerCase();
  if (language && language !== 'en') return false;

  const name = asString(product.name);
  return !/[\u3000-\u30ff\u3400-\u9fff]/u.test(name)
    && !/\b(?:japanese|japan|jp version)\b/i.test(name);
}

function isSealedPokemonProduct(product: TcggoProduct) {
  const name = asString(product.name);
  return /\b(?:booster(?:\s+(?:box|bundle|pack))?|elite trainer box|etb|premium collection|special collection|collection box|collection|mini tin|tin|blister|box|bundle|build and battle|theme deck|starter deck|display)\b/i
    .test(name)
    && !/\b(?:sleeves?|playmat|coin|binder|portfolio|deck box|toploaders?)\b/i.test(name);
}

function mapProduct(product: TcggoProduct): PokemonBox | null {
  if (
    (typeof product.id !== 'string' && typeof product.id !== 'number')
    || !asString(product.name)
    || !isEnglish(product)
    || !isSealedPokemonProduct(product)
  ) {
    return null;
  }

  const episode = getEpisode(product);
  const prices = isRecord(product.prices) ? product.prices : {};
  const cardmarketPrice = isRecord(prices.cardmarket) ? prices.cardmarket : {};
  const tcgplayerPrice = isRecord(prices.tcg_player) ? prices.tcg_player : {};
  const cardmarketMarketPrice = asPrice(cardmarketPrice.lowest_EU_only)
    ?? asPrice(cardmarketPrice.lowest)
    ?? asPrice(cardmarketPrice.lowest_near_mint_EU_only)
    ?? asPrice(cardmarketPrice.lowest_near_mint);
  const marketPrice = cardmarketMarketPrice ?? asPrice(tcgplayerPrice.market_price);
  const name = asString(product.name);
  const productId = String(product.id);
  const episodeName = asString(episode.name);
  const image = asString(product.image);
  const links = isRecord(product.links) ? product.links : {};
  const marketPriceUrl = asString(product.tcggo_url) || asString(links.cardmarket);
  const series = isRecord(episode.series) ? asString(episode.series.name) : '';
  const marketPriceCurrency = cardmarketMarketPrice !== null
    ? asString(cardmarketPrice.currency)
    : asString(tcgplayerPrice.currency);

  return {
    id: `tcggo-${productId}`,
    name,
    type: /\bbooster\s+box\b/i.test(name) ? 'booster-box' : 'box',
    set: episodeName ? { name: episodeName } : undefined,
    series: series || 'Pokémon TCG',
    releaseDate: asString(episode.released_at) || undefined,
    images: image ? { product: image } : undefined,
    marketPrice,
    marketPriceSource: marketPrice === null ? undefined : 'TCGGO',
    marketPriceCurrency: marketPriceCurrency || 'USD',
    marketPriceUrl: marketPriceUrl || undefined,
    marketPriceUpdatedAt: marketPrice === null ? undefined : new Date().toISOString(),
  };
}

export async function searchTcggoSealedProducts(query: string): Promise<PokemonBox[]> {
  const apiKey = process.env.TCGGO_RAPIDAPI_KEY?.trim();
  if (!apiKey) {
    throw new TcggoApiError(
      'Pro vyhledávání zapečetěných produktů nastav TCGGO_RAPIDAPI_KEY v souboru .env.local.',
      503,
    );
  }

  const url = new URL(apiBase);
  url.searchParams.set('search', query);
  url.searchParams.set('sort', 'relevance');
  url.searchParams.set('lang', 'en');
  url.searchParams.set('currency', 'USD');

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        'x-rapidapi-key': apiKey,
        'x-rapidapi-host': 'cardmarket-api-tcg.p.rapidapi.com',
      },
      cache: 'no-store',
    });
  } catch {
    throw new TcggoApiError('TCGGO API se nepodařilo kontaktovat.');
  }

  if (!response.ok) {
    throw new TcggoApiError(
      response.status === 401 || response.status === 403
        ? 'TCGGO odmítlo RapidAPI klíč. Zkontroluj TCGGO_RAPIDAPI_KEY.'
        : response.status === 429
          ? 'TCGGO omezilo počet požadavků.'
          : response.status === 404
            ? 'TCGGO nenašlo endpoint pro vyhledávání produktů (404).'
          : `TCGGO vrátilo chybu (${response.status}).`,
      response.status === 429 ? 503 : 502,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new TcggoApiError('TCGGO vrátilo neplatná produktová data.');
  }

  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new TcggoApiError('TCGGO vrátilo neplatný formát produktových dat.');
  }

  return payload.data
    .filter(isRecord)
    .map((product) => mapProduct(product as TcggoProduct))
    .filter((product): product is PokemonBox => product !== null)
    .slice(0, 20);
}
