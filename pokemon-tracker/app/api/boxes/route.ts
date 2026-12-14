import { NextRequest, NextResponse } from 'next/server';
import { readJustTcgCache, writeJustTcgCache } from '@/lib/justtcg-cache';
import { searchTcggoSealedProducts, TcggoApiError } from '@/lib/tcggo-product';
import type { PokemonBox } from '@/types/box';

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get('query')?.trim();

  if (!query) {
    return NextResponse.json({ error: 'Chybí vyhledávaný produkt.' }, { status: 400 });
  }

  const cacheValue = { query: query.toLowerCase() };
  const cached = await readJustTcgCache<PokemonBox[]>(
    'tcggo-sealed-search-v1',
    cacheValue,
    60 * 60,
  );
  if (cached) return NextResponse.json(cached);

  try {
    const products = await searchTcggoSealedProducts(query);
    await writeJustTcgCache('tcggo-sealed-search-v1', cacheValue, products);
    return NextResponse.json(products);
  } catch (error) {
    console.error('TCGGO sealed-product search failed:', error);
    return NextResponse.json(
      {
        error: error instanceof TcggoApiError
          ? error.message
          : 'Katalog zapečetěných produktů se nepodařilo načíst.',
      },
      { status: error instanceof TcggoApiError ? error.status : 502 },
    );
  }
}
