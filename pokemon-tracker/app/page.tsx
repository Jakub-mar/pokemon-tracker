'use client';

import { useState, type FormEvent } from 'react';
import { PokemonBoxCard } from '@/components/PokemonBoxCard';
import { PokemonCard } from '@/components/PokemonCard';
import { ProfileCard } from '@/components/auth/ProfileCard';
import { SearchForm } from '@/components/SearchForm';
import { SiteHeader } from '@/components/SiteHeader';
import { getFallbackBoxes, searchPokemonBoxes } from '@/lib/box-api';
import { getFallbackCards, searchPokemonCards, type PokemonCardSearchPage } from '@/lib/pokemon-api';
import type { PokemonBox } from '@/types/box';
import type { PokemonCard as PokemonCardData } from '@/types/pokemon';

export default function Home() {
  const [search, setSearch] = useState('');
  const [cards, setCards] = useState<PokemonCardData[]>([]);
  const [boxes, setBoxes] = useState<PokemonBox[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMoreCards, setIsLoadingMoreCards] = useState(false);
  const [activeCardQuery, setActiveCardQuery] = useState('');
  const [nextCardOffset, setNextCardOffset] = useState<number | null>(null);
  const [error, setError] = useState('');

  async function searchCards(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();

    if (!query) {
      setCards([]);
      setBoxes([]);
      setActiveCardQuery('');
      setNextCardOffset(null);
      setError('Zadej název karty, Pokémona nebo boxu.');
      return;
    }

    setIsLoading(true);
    setError('');
    setActiveCardQuery(query);
    setNextCardOffset(null);

    const [cardResult, boxResult] = await Promise.allSettled([
      searchPokemonCards(query),
      searchPokemonBoxes(query),
    ]);
    const cardResults =
      cardResult.status === 'fulfilled' ? cardResult.value.cards : getFallbackCards(query);
    const boxResults =
      boxResult.status === 'fulfilled' ? boxResult.value : getFallbackBoxes(query);
    setCards(cardResults);
    setBoxes(boxResults);
    setNextCardOffset(
      cardResult.status === 'fulfilled' ? cardResult.value.nextOffset : null,
    );

    if (cardResult.status === 'rejected') {
      setError('Databáze karet je teď dočasně nedostupná. Zobrazené výsledky mohou být neúplné; zkus to prosím za chvíli znovu.');
    } else if (
      !cardResults.length
      && !boxResults.length
      && !(cardResult.status === 'fulfilled' && cardResult.value.hasMore)
    ) {
      setError(`Pro „${query}“ jsme žádnou kartu ani box nenašli.`);
    } else if (boxResult.status === 'rejected') {
      setError('Boxy se teď nepodařilo načíst. Zobrazené výsledky mohou být neúplné; zkus to prosím za chvíli znovu.');
    }
    setIsLoading(false);
  }

  async function loadMoreCards() {
    if (isLoadingMoreCards || !activeCardQuery || nextCardOffset === null) return;

    setIsLoadingMoreCards(true);
    setError('');
    try {
      const page: PokemonCardSearchPage = await searchPokemonCards(activeCardQuery, nextCardOffset);
      setCards((current) => [...current, ...page.cards]);
      setNextCardOffset(page.nextOffset);
    } catch {
      setError('Další karty se nepodařilo načíst. Zkus to prosím znovu.');
    } finally {
      setIsLoadingMoreCards(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white font-sans">
      <SiteHeader />

      <main className="max-w-6xl mx-auto px-6 py-10">
        <ProfileCard />

        <div id="search" className="mb-10 text-center">
          <h2 className="text-4xl font-extrabold mb-3">Sleduj ceny Pokémon karet a boxů</h2>
          <p className="text-slate-400 mb-6">Aktuální přehled tržních cen, PSA ohodnocení a odkazů na nákup.</p>
          <SearchForm
            search={search}
            isLoading={isLoading}
            onSearchChange={setSearch}
            onSubmit={searchCards}
          />
        </div>

        {error && <p className="mb-8 text-center text-rose-400">{error}</p>}

        {!cards.length && !boxes.length && nextCardOffset === null && !error && !isLoading && (
          <div className="py-16 text-center text-slate-500">
            <p className="text-lg font-semibold text-slate-300">Vyhledej svou první kartu nebo box</p>
            <p className="mt-2 text-sm">Výsledky se objeví tady po zadání názvu.</p>
          </div>
        )}

        {(cards.length > 0 || nextCardOffset !== null) && (
          <section className="mb-10">
            <h3 className="mb-4 text-xl font-bold">Karty</h3>
            {cards.length > 0 && (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {cards.map((card) => <PokemonCard key={card.id} card={card} />)}
              </div>
            )}
            {nextCardOffset !== null && (
              <div className="mt-6 text-center">
                <button
                  type="button"
                  onClick={loadMoreCards}
                  disabled={isLoadingMoreCards}
                  className="rounded-xl border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-yellow-500 hover:text-yellow-300 disabled:cursor-wait disabled:opacity-60"
                >
                  {isLoadingMoreCards ? 'Načítám další karty…' : 'Načíst další karty'}
                </button>
              </div>
            )}
          </section>
        )}

        {boxes.length > 0 && (
          <section>
            <h3 className="mb-4 text-xl font-bold">Boxy</h3>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {boxes.map((box) => <PokemonBoxCard key={box.id} box={box} />)}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}