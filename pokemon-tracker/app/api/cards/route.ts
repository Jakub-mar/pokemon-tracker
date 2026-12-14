import { NextRequest, NextResponse } from 'next/server';
import { getBoxSetQuery } from '@/lib/box-api';
import { readJustTcgCache, writeJustTcgCache } from '@/lib/justtcg-cache';
import { parseTcgCardId } from '@/lib/pokemon-api';
import type { PokemonCard, TcgPlayerPriceMap } from '@/types/pokemon';

function normalizeText(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeTcgSetId(value: string) {
  return normalizeText(value).replace(/^([a-z]+)0+(?=\d)/, '$1');
}

type ParsedSearchQuery = {
  name: string;
  number: string;
  denominator: string;
  setCode: string;
  setName: string;
};

function parseSearchQuery(query: string): ParsedSearchQuery {
  const trimmed = query.trim();
  const parts = trimmed.split(/\s+[—–-]\s+/);
  const isNumberSegment = (value: string) => /^#?\d+(?:\s*\/\s*\d+)?$/.test(value.trim());
  const numberIsSeparate = parts.length === 2 && isNumberSegment(parts[1]);
  const numberAndSetAreSeparate = parts.length >= 3 && isNumberSegment(parts[1]);
  const cardDetails = numberAndSetAreSeparate || numberIsSeparate
    ? `${parts[0]} ${parts[1]}`
    : parts[0];
  const setDetails = numberAndSetAreSeparate
    ? parts.slice(2).join(' ')
    : numberIsSeparate
      ? ''
      : parts.slice(1).join(' ');
  const setCodeSuffix = /\(([^()]*)\)\s*$/.exec(setDetails);
  const setDetailsWithoutCode = setCodeSuffix
    ? setDetails.slice(0, setCodeSuffix.index).trim()
    : setDetails.trim();
  const setSeparatorIndex = setDetailsWithoutCode.indexOf(':');
  const setCode = setSeparatorIndex >= 0
    ? setDetailsWithoutCode.slice(0, setSeparatorIndex).trim()
    : setCodeSuffix?.[1].trim() ?? '';
  const setName = setSeparatorIndex >= 0
    ? setDetailsWithoutCode.slice(setSeparatorIndex + 1).trim()
    : setDetailsWithoutCode;
  const numberMatch =
    /#\s*(\d+)(?:\s*\/\s*(\d+))?|\b(\d+)\s*\/\s*(\d+)/i.exec(cardDetails) ??
    /(?:^|\s)(\d+)$/.exec(cardDetails);

  if (!numberMatch) {
    return { name: cardDetails.trim(), number: '', denominator: '', setCode, setName };
  }

  const number = numberMatch[1] ?? numberMatch[3] ?? numberMatch[1];
  const denominator = numberMatch[2] ?? numberMatch[4] ?? '';
  const name = `${cardDetails.slice(0, numberMatch.index)} ${cardDetails.slice(numberMatch.index + numberMatch[0].length)}`
    .replace(/\s+/g, ' ')
    .trim();

  return {
    name,
    number,
    denominator,
    setCode,
    setName,
  };
}

function matchesQuery(card: PokemonCard, parsedQuery: ParsedSearchQuery) {
  const { name, number, denominator } = parsedQuery;
  const normalizedName = normalizeText(name);
  const normalizedCardName = normalizeText(card.name);
  const searchTerms = normalizedName.split(/\s+/).filter(Boolean);
  const cardNameTerms = normalizedCardName.split(/\s+/).filter(Boolean);
  const nameMatches =
    !searchTerms.length ||
    normalizedCardName.includes(normalizedName) ||
    searchTerms.every((term) => cardNameTerms.some((cardTerm) => cardTerm.startsWith(term)));

  const [cardNumber, cardNumberDenominator] = (card.number ?? '').split('/');
  const cardDenominator = cardNumberDenominator ?? String(card.set?.printedTotal ?? '');
  const numberMatches =
    !number ||
    (
      normalizeCardNumber(cardNumber) === normalizeCardNumber(number)
      && (
        !denominator
        || !cardDenominator
        || normalizeCardNumber(cardDenominator) === normalizeCardNumber(denominator)
      )
    );

  return nameMatches && numberMatches;
}

type TcgDexCardSummary = {
  id: string;
  localId: string;
  name: string;
  image?: string;
};

type TcgDexSetSummary = {
  id: string;
  name: string;
  cardCount?: { official?: number };
};

type JustTcgVariantSummary = {
  condition?: unknown;
  printing?: unknown;
  price?: unknown;
};

type JustTcgCardSummary = {
  id?: unknown;
  uuid?: unknown;
  name?: unknown;
  set?: unknown;
  set_name?: unknown;
  number?: unknown;
  rarity?: unknown;
  tcgplayerId?: unknown;
  variants?: unknown;
};

type JustTcgSearchPayload = {
  data: JustTcgCardSummary[];
  meta?: { hasMore?: unknown; total?: unknown };
};

const cardsPerPage = 20;

function matchesSetQuery(card: JustTcgCardSummary, query: ParsedSearchQuery) {
  const setName = typeof card.set_name === 'string' ? normalizeText(card.set_name) : '';
  const setId = typeof card.set === 'string' ? normalizeText(card.set) : '';
  const requestedSetName = normalizeText(query.setName);
  const requestedSetCode = normalizeText(query.setCode);

  const nameMatches = !requestedSetName || setName.includes(requestedSetName);
  const codeMatches =
    !requestedSetCode
    || !setId
    || setId.includes(requestedSetCode)
    || setName.includes(requestedSetCode);

  return requestedSetName ? nameMatches : codeMatches;
}

function normalizeCardNumber(value: string) {
  return normalizeText(value.split('/')[0]).replace(/\s/g, '').replace(/^0+(?=\d)/, '');
}

function getMatchingTcgDexCard(card: JustTcgCardSummary, images: PokemonCard[]) {
  const name = typeof card.name === 'string' ? normalizeText(card.name) : '';
  const number = typeof card.number === 'string' ? normalizeCardNumber(card.number) : '';
  const matchingCards = images.filter((image) => (
    (!number || normalizeCardNumber(image.number) === number)
    && (normalizeText(image.name).includes(name) || name.includes(normalizeText(image.name)))
  ));
  const setName = typeof card.set_name === 'string' ? normalizeText(card.set_name) : '';
  const setMatches = matchingCards.filter((image) => {
    const imageSetName = normalizeText(image.set.name);
    if (imageSetName.includes(setName) || setName.includes(imageSetName)) return true;

    const requestedTerms = setName.split(/\s+/).filter(Boolean);
    const imageTerms = new Set(imageSetName.split(/\s+/));
    const overlap = requestedTerms.filter((term) => imageTerms.has(term)).length;
    return overlap >= Math.min(2, requestedTerms.length);
  });
  const candidates = setMatches.length ? setMatches : matchingCards;

  return candidates.length === 1 ? candidates[0] : undefined;
}

function getJustTcgCardName(value: string) {
  const cardName = value.split(/\s+[—–]\s+/)[0].trim();
  return cardName
    .replace(/\s+-\s+\d+\s*\/\s*\d+.*$/, '')
    .replace(/\s+#?\d+\s*\/\s*\d+\s*$/, '')
    .trim();
}

function mapJustTcgCard(card: JustTcgCardSummary, images: PokemonCard[]): PokemonCard | undefined {
  const id = typeof card.id === 'string' ? card.id : '';
  const sourceName = typeof card.name === 'string' ? card.name : '';
  const setName = typeof card.set_name === 'string' ? card.set_name : '';
  const number = typeof card.number === 'string' ? card.number : '—';
  if ((!id && typeof card.uuid !== 'string') || !sourceName || !setName) return undefined;

  const prices: TcgPlayerPriceMap = {};
  const variants = Array.isArray(card.variants) ? card.variants as JustTcgVariantSummary[] : [];
  for (const variant of variants) {
    if (
      typeof variant.price !== 'number'
      || !Number.isFinite(variant.price)
      || typeof variant.printing !== 'string'
    ) {
      continue;
    }

    const printing = variant.printing.toLowerCase();
    const priceKey = printing.includes('reverse')
      ? 'reverseHolofoil'
      : printing.includes('holo')
        ? 'holofoil'
        : printing.includes('1st edition')
          ? '1stEditionHolofoil'
          : printing.includes('unlimited')
            ? 'unlimitedHolofoil'
            : 'normal';
    prices[priceKey] = { market: variant.price };
  }

  const tcgplayerId = typeof card.tcgplayerId === 'string' ? card.tcgplayerId : '';
  const tcgdexCard = getMatchingTcgDexCard(card, images);
  const tcgplayerImage = tcgplayerId
    ? `https://tcgplayer-cdn.tcgplayer.com/product/${encodeURIComponent(tcgplayerId)}_in_1000x1000.jpg`
    : undefined;
  const tcgdexImages = tcgdexCard && tcgdexCard.images.small !== '/card-placeholder.svg'
    ? tcgdexCard.images
    : undefined;
  return {
    id: id || String(card.uuid),
    name: tcgdexCard?.name ?? getJustTcgCardName(sourceName),
    number,
    set: tcgdexCard?.set ?? { name: setName },
    tcgdexId: tcgdexCard?.tcgdexId,
    images: tcgdexImages
      ?? (tcgplayerImage
        ? { small: tcgplayerImage, large: tcgplayerImage }
        : {
          small: '/card-placeholder.svg',
          large: '/card-placeholder.svg',
        }),
    rarity: typeof card.rarity === 'string' ? card.rarity : undefined,
    dataSource: 'justtcg',
    tcgplayer: {
      url: tcgplayerId ? `https://www.tcgplayer.com/product/${encodeURIComponent(tcgplayerId)}` : undefined,
      prices,
    },
  };
}

async function searchJustTcgCards(parsedQuery: ParsedSearchQuery, apiKey: string, offset: number) {
  const cacheValue = { name: parsedQuery.name, number: parsedQuery.number, offset };
  const cached = await readJustTcgCache<{
    cards: JustTcgSearchPayload['data'];
    hasMore: boolean;
    total?: number | null;
  }>(
    'card-search-v2',
    cacheValue,
    24 * 60 * 60,
  );
  if (cached) {
    return {
      ...cached,
      total: typeof cached.total === 'number' ? cached.total : null,
    };
  }

  const url = new URL('https://api.justtcg.com/v1/cards');
  url.searchParams.set('game', 'pokemon');
  url.searchParams.set('condition', 'NM');
  url.searchParams.set('priceHistoryDuration', '1y');
  url.searchParams.set('limit', String(cardsPerPage));
  url.searchParams.set('offset', String(offset));
  if (parsedQuery.name) url.searchParams.set('q', parsedQuery.name);
  if (parsedQuery.number) url.searchParams.set('number', parsedQuery.number);

  const response = await fetch(url, {
    headers: { 'x-api-key': apiKey },
    next: { revalidate: 300 },
  });
  if (!response.ok) {
    throw new Error(`JustTCG vrátilo chybu (${response.status}).`);
  }

  const payload: unknown = await response.json();
  if (
    !payload
    || typeof payload !== 'object'
    || !('data' in payload)
    || !Array.isArray(payload.data)
  ) {
    throw new Error('JustTCG vrátilo neočekávaná data.');
  }

  const searchPayload = payload as JustTcgSearchPayload;
  const result = {
    cards: searchPayload.data,
    hasMore: searchPayload.meta?.hasMore === true,
    total:
      typeof searchPayload.meta?.total === 'number'
      && Number.isSafeInteger(searchPayload.meta.total)
      && searchPayload.meta.total >= 0
        ? searchPayload.meta.total
        : null,
  };
  await writeJustTcgCache('card-search-v2', cacheValue, result);
  return result;
}

async function searchTcgDexCards(parsedQuery: ParsedSearchQuery) {
  const cardsUrl = new URL('https://api.tcgdex.net/v2/en/cards');
  if (parsedQuery.name) {
    cardsUrl.searchParams.set('name', parsedQuery.name);
  } else {
    cardsUrl.searchParams.set('localId', parsedQuery.number);
  }

  const [cardsResponse, setsResponse] = await Promise.all([
    fetch(cardsUrl, { next: { revalidate: 300 } }),
    fetch('https://api.tcgdex.net/v2/en/sets', { next: { revalidate: 3600 } }),
  ]);

  if (!cardsResponse.ok || !setsResponse.ok) {
    throw new Error('TCGdex search failed.');
  }

  const [result, sets]: [TcgDexCardSummary[], TcgDexSetSummary[]] = await Promise.all([
    cardsResponse.json(),
    setsResponse.json(),
  ]);
  const setsById = new Map(sets.map((set) => [set.id, set]));
  const cards: PokemonCard[] = result
    .map((card): PokemonCard => {
      const setId = card.id.slice(0, -(card.localId.length + 1));
      const set = setsById.get(setId);
      const image = card.image?.replace(/\/$/, '');

      return {
        id: card.id,
        name: card.name,
        number: card.localId,
        set: { id: setId, name: set?.name ?? setId, printedTotal: set?.cardCount?.official },
        tcgdexId: card.id,
        images: image
          ? {
            small: `${image}/low.png`,
            large: `${image}/high.png`,
          }
          : {
            small: '/card-placeholder.svg',
            large: '/card-placeholder.svg',
          },
        dataSource: 'tcgdex',
      };
    })
    .filter((card) => matchesQuery(card, parsedQuery));

  return cards;
}

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get('query')?.trim();
  const rawOffset = request.nextUrl.searchParams.get('offset') ?? '0';
  const offset = Number(rawOffset);

  if (!query) {
    return NextResponse.json({ error: 'Chybí vyhledávaný název.' }, { status: 400 });
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return NextResponse.json({ error: 'Neplatná stránka výsledků.' }, { status: 400 });
  }

  const tcgCardId = parseTcgCardId(query);
  if (tcgCardId) {
    try {
      const tcgDexCards = await searchTcgDexCards({
        name: '',
        number: tcgCardId.cardNumber,
        denominator: '',
        setCode: '',
        setName: '',
      });
      const cards = tcgDexCards.filter((card) => {
        const tcgDexId = card.tcgdexId ?? '';
        const separatorIndex = tcgDexId.indexOf('-');
        if (separatorIndex < 0) {
          return false;
        }

        const setId = tcgDexId.slice(0, separatorIndex);
        const cardNumber = tcgDexId.slice(separatorIndex + 1);
        return normalizeTcgSetId(setId) === normalizeTcgSetId(tcgCardId.setCode)
          && normalizeCardNumber(cardNumber) === normalizeCardNumber(tcgCardId.cardNumber);
      });

      return NextResponse.json({
        cards,
        hasMore: false,
        nextOffset: null,
        total: cards.length,
      });
    } catch (error) {
      console.error('TCG ID card lookup failed:', error);
      return NextResponse.json(
        { error: 'Vyhledávání karty podle TCG ID se nepodařilo.' },
        { status: 502 },
      );
    }
  }

  const parsedQuery = parseSearchQuery(query);
  parsedQuery.name = getBoxSetQuery(parsedQuery.name);
  const { name, number } = parsedQuery;
  if (!name && !number) {
    return NextResponse.json({ error: 'Zadej název karty nebo číslo karty.' }, { status: 400 });
  }

  const apiKey = process.env.JUSTTCG_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Na serveru není nastavený JUSTTCG_API_KEY.' },
      { status: 503 },
    );
  }

  try {
    const justTcgResult = await searchJustTcgCards(parsedQuery, apiKey, offset);
    let imageCards: PokemonCard[] = [];
    try {
      imageCards = await searchTcgDexCards(parsedQuery);
    } catch (error) {
      console.error('TCGdex card image lookup failed:', error);
    }

    const justTcgCards = justTcgResult.cards
      .filter((card) => {
        const name = typeof card.name === 'string' ? card.name : '';
        const number = typeof card.number === 'string' ? card.number : '';
        return matchesSetQuery(card, parsedQuery) && matchesQuery({
          id: typeof card.id === 'string' ? card.id : '',
          name,
          number,
          set: { name: typeof card.set_name === 'string' ? card.set_name : '' },
          images: { small: '', large: '' },
        }, parsedQuery);
      })
      .map((card) => mapJustTcgCard(card, imageCards))
      .filter((card): card is PokemonCard => card !== undefined);
    const matchedTcgDexIds = new Set(
      justTcgCards.map((card) => card.tcgdexId).filter((id): id is string => Boolean(id)),
    );
    const supplementalStarCards = offset === 0
      ? imageCards.filter((card) => (
        /[☆★]/u.test(card.name)
        && matchesQuery(card, parsedQuery)
        && matchesSetQuery({
          set: card.set.id,
          set_name: card.set.name,
        }, parsedQuery)
        && !matchedTcgDexIds.has(card.id)
        && !justTcgCards.some((existing) => (
          normalizeText(existing.name) === normalizeText(card.name)
          && normalizeCardNumber(existing.number) === normalizeCardNumber(card.number)
          && normalizeText(existing.set.name) === normalizeText(card.set.name)
        ))
      ))
      : [];
    const cards = [...justTcgCards, ...supplementalStarCards];
    const total = justTcgResult.total === null
      ? null
      : justTcgResult.total + supplementalStarCards.length;

    return NextResponse.json({
      cards,
      hasMore: justTcgResult.hasMore,
      nextOffset: justTcgResult.hasMore ? offset + cardsPerPage : null,
      total,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Databázi karet se nepodařilo kontaktovat.';
    return NextResponse.json(
      { error: message },
      { status: 502 },
    );
  }
}