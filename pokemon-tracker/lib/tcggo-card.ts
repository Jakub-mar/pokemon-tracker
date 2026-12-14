type TcggoCard = Record<string, unknown>;

export type TcggoPsaPrices = {
  currency: string;
  grades: Array<{ grade: number; price: number; sampleSize: number | null }>;
};

export class TcggoCardApiError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function normalize(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function normalizeCardNumber(value: string) {
  return normalize(value.split('/')[0]).replace(/^0+(?=\d)/, '');
}

function normalizeTcgId(value: string) {
  const [setCode, cardNumber] = value.split('-', 2);
  if (!setCode || !cardNumber) return normalize(value);

  const normalizedSetCode = setCode.replace(/^([a-z]+)0+(?=\d)/i, '$1');
  return `${normalize(normalizedSetCode)}-${normalize(cardNumber)}`;
}

function findMatchingCard(
  cards: TcggoCard[],
  tcgId: string,
  name: string,
  setName: string,
  number: string,
) {
  if (tcgId) {
    return cards.find((card) => normalizeTcgId(asString(card.tcgid)) === normalizeTcgId(tcgId));
  }

  const expectedName = normalize(name);
  const expectedSet = normalize(setName);
  const expectedNumber = normalizeCardNumber(number);

  return cards.find((card) => {
    const episode = isRecord(card.episode) ? card.episode : {};
    return normalize(asString(card.name)) === expectedName
      && normalize(asString(episode.name)) === expectedSet
      && normalizeCardNumber(asString(card.card_number)) === expectedNumber;
  });
}

export async function searchTcggoPsaPrices({
  tcgId,
  name,
  setName,
  number,
}: {
  tcgId: string;
  name: string;
  setName: string;
  number: string;
}): Promise<TcggoPsaPrices> {
  const apiKey = process.env.TCGGO_RAPIDAPI_KEY?.trim();
  if (!apiKey) {
    throw new TcggoCardApiError(
      'Pro ceny PSA z TCGGO nastav TCGGO_RAPIDAPI_KEY v souboru .env.local.',
      503,
    );
  }

  const url = new URL('https://cardmarket-api-tcg.p.rapidapi.com/pokemon/cards/search');
  if (tcgId) {
    url.searchParams.set('tcgid', normalizeTcgId(tcgId));
  } else {
    url.searchParams.set('search', `${name} ${number} ${setName}`);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        'x-rapidapi-key': apiKey,
        'x-rapidapi-host': 'cardmarket-api-tcg.p.rapidapi.com',
      },
      next: { revalidate: 1800 },
    });
  } catch {
    throw new TcggoCardApiError('TCGGO API se nepodařilo kontaktovat.');
  }

  if (!response.ok) {
    throw new TcggoCardApiError(
      response.status === 401 || response.status === 403
        ? 'TCGGO odmítlo RapidAPI klíč. Zkontroluj TCGGO_RAPIDAPI_KEY.'
        : response.status === 429
          ? 'TCGGO omezilo počet požadavků.'
          : `TCGGO vrátilo chybu (${response.status}).`,
      response.status === 429 ? 503 : 502,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new TcggoCardApiError('TCGGO vrátilo neplatná cenová data.');
  }

  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new TcggoCardApiError('TCGGO vrátilo neplatný formát cenových dat.');
  }

  const cards = payload.data.filter(isRecord);
  const card = findMatchingCard(cards, tcgId, name, setName, number);
  const prices = isRecord(card?.prices) ? card.prices : {};
  const ebay = isRecord(prices.ebay) ? prices.ebay : {};
  const graded = isRecord(ebay.graded) ? ebay.graded : {};
  const psa = isRecord(graded.psa) ? graded.psa : {};
  const grades = Object.entries(psa).flatMap(([gradeLabel, value]) => {
    const grade = Number(gradeLabel);
    if (!Number.isFinite(grade) || !isRecord(value)) return [];

    const price = value.median_price;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return [];

    const sampleSize = value.sample_size;
    return [{
      grade,
      price,
      sampleSize: typeof sampleSize === 'number' && Number.isSafeInteger(sampleSize)
        ? sampleSize
        : null,
    }];
  }).sort((first, second) => first.grade - second.grade);

  return {
    currency: /^[A-Z]{3}$/i.test(asString(ebay.currency))
      ? asString(ebay.currency).toUpperCase()
      : 'USD',
    grades,
  };
}
