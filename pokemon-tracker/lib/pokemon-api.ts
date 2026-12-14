import type { PokemonCard } from '@/types/pokemon';

const charizardFallback: PokemonCard = {
  id: 'base1-4',
  name: 'Charizard',
  number: '4',
  set: { name: 'Base Set' },
  images: {
    small: 'https://images.pokemontcg.io/base1/4.png',
    large: 'https://images.pokemontcg.io/base1/4_hires.png',
  },
};

const charizardExFallback: PokemonCard = {
  id: 'cel23-223',
  name: 'Charizard ex',
  number: '223/197',
  set: { name: 'Celebrations' },
  rarity: 'Rare Holo',
  images: {
    small: 'https://images.pokemontcg.io/cel/223.png',
    large: 'https://images.pokemontcg.io/cel/223_hires.png',
  },
  tcgplayer: {
    prices: {
      holofoil: {
        low: 18,
        mid: 24,
        high: 31,
        market: 26,
      },
    },
  },
};

export type PokemonCardSearchPage = {
  cards: PokemonCard[];
  hasMore: boolean;
  nextOffset: number | null;
  total: number | null;
};

export function parseTcgCardId(value: string) {
  const match = /^([a-z0-9]+)-([a-z0-9]*\d[a-z0-9]*)$/i.exec(value.trim());
  if (!match) {
    return null;
  }

  return { setCode: match[1], cardNumber: match[2] };
}

export async function searchPokemonCards(query: string, offset = 0): Promise<PokemonCardSearchPage> {
  const params = new URLSearchParams({ query, offset: String(offset) });
  const response = await fetch(`/api/cards?${params}`);

  if (!response.ok) {
    throw new Error('Vyhledávání se nepodařilo.');
  }

  const result: unknown = await response.json();
  if (
    !result
    || typeof result !== 'object'
    || !('cards' in result)
    || !Array.isArray(result.cards)
    || !('hasMore' in result)
    || typeof result.hasMore !== 'boolean'
    || !('nextOffset' in result)
    || (result.nextOffset !== null && typeof result.nextOffset !== 'number')
    || !('total' in result)
    || (result.total !== null && typeof result.total !== 'number')
  ) {
    throw new Error('Vyhledávání vrátilo neplatné výsledky.');
  }

  return result as PokemonCardSearchPage;
}

export function getFallbackCards(query: string): PokemonCard[] {
  const normalized = query.toLowerCase();
  const numberMatch =
    /#\s*(\d+)(?:\s*\/\s*(\d+))?|\b(\d+)\s*\/\s*(\d+)/i.exec(query) ??
    /(?:^|\s)(\d+)$/.exec(query);
  const cardNumber = numberMatch ? numberMatch[1] ?? numberMatch[3] : '';
  const denominator = numberMatch ? numberMatch[2] ?? numberMatch[4] ?? '' : '';

  if (
    normalized.includes('charizard ex') &&
    (!cardNumber || (cardNumber === '223' && (!denominator || denominator === '197')))
  ) {
    return [charizardExFallback];
  }

  if (
    normalized.includes('charizard') &&
    !normalized.includes('charizard ex') &&
    (!cardNumber || (cardNumber === '4' && !denominator))
  ) {
    return [charizardFallback];
  }

  return [];
}
