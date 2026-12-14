'use client';

import { useState, type FormEvent } from 'react';
import { PokemonBoxCard } from '@/components/PokemonBoxCard';
import { PokemonCard } from '@/components/PokemonCard';
import { PokemonSetCard } from '@/components/PokemonSetCard';
import { ProfileCard } from '@/components/auth/ProfileCard';
import { SearchForm } from '@/components/SearchForm';
import { SearchFilters } from '@/components/SearchFilters';
import { SiteHeader } from '@/components/SiteHeader';
import { searchPokemonBoxes } from '@/lib/box-api';
import {
  getFallbackCards,
  parseTcgCardId,
  searchPokemonCards,
  type PokemonCardSearchPage,
} from '@/lib/pokemon-api';
import { updateSearchState, useSearchState } from '@/lib/search-state';
import { getFallbackSets, searchPokemonSets } from '@/lib/set-api';

function getCardMarketPrice(card: PokemonCardSearchPage['cards'][number]) {
  const prices = Object.values(card.tcgplayer?.prices ?? {})
    .map((variant) => variant?.market)
    .filter((price): price is number => (
      typeof price === 'number' && Number.isFinite(price) && price >= 0
    ));

  return prices.length ? Math.max(...prices) : null;
}

async function loadCardPageWithRetry(query: string, offset: number) {
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await searchPokemonCards(query, offset);
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Načítání další stránky karet selhalo.');
}

export default function Home() {
  const {
    search,
    submittedSearch,
    cardSort,
    setName,
    cardNumber,
    series,
    resultType,
    cards,
    boxes,
    sets,
    activeCardQuery,
    nextCardOffset,
    cardTotal,
    error,
  } = useSearchState();
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMoreCards, setIsLoadingMoreCards] = useState(false);
  const availableSets = Array.from(new Set([
    ...cards.map((card) => card.set.name),
    ...sets.map((set) => set.name),
    ...boxes.map((box) => box.set?.name ?? ''),
  ].filter(Boolean))).sort((left, right) => left.localeCompare(right));
  const availableSeries = Array.from(new Set([
    ...sets.map((set) => set.series ?? ''),
    ...boxes.map((box) => box.series ?? ''),
  ].filter(Boolean))).sort((left, right) => left.localeCompare(right));
  const availableCardNumbers = Array.from(new Set(
    cards.map((card) => card.number).filter(Boolean),
  )).sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
  const hasSearched = Boolean(
    submittedSearch.trim() || cards.length || boxes.length || sets.length,
  );
  const exactCardCount = cardTotal ?? (nextCardOffset === null ? cards.length : null);
  const allResultCount = exactCardCount === null
    ? null
    : exactCardCount + boxes.length + sets.length;
  const sortedCards = cardSort === 'default'
    ? cards
    : [...cards].sort((first, second) => {
      const firstPrice = getCardMarketPrice(first);
      const secondPrice = getCardMarketPrice(second);
      if (firstPrice === null) return secondPrice === null ? 0 : 1;
      if (secondPrice === null) return -1;
      return cardSort === 'price-asc'
        ? firstPrice - secondPrice
        : secondPrice - firstPrice;
    });

  async function searchCards(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    const set = setName.trim();
    const number = cardNumber.trim();
    const setSeries = series.trim();
    const isTcgIdSearch = parseTcgCardId(query) !== null;
    const effectiveCardQuery = isTcgIdSearch
      ? query
      : [
        query,
        number ? `#${number.replace(/^#/, '')}` : '',
        set ? `— ${set}` : '',
      ].filter(Boolean).join(' ').trim();
    const boxQuery = isTcgIdSearch ? '' : [set, query].filter(Boolean).join(' ') || setSeries;
    const setQuery = isTcgIdSearch ? '' : set || query || setSeries;

    if (!query && !set && !number && !setSeries) {
      updateSearchState((current) => ({
        ...current,
        submittedSearch: '',
        cards: [],
        boxes: [],
        sets: [],
        activeCardQuery: '',
        nextCardOffset: null,
        cardTotal: null,
        error: 'Zadej název karty, Pokémona, edice nebo boxu.',
      }));
      return;
    }

    setIsLoading(true);
    updateSearchState((current) => ({
      ...current,
      error: '',
      activeCardQuery: effectiveCardQuery,
      nextCardOffset: null,
    }));

    const [cardResult, boxResult, setResult] = await Promise.allSettled([
      !effectiveCardQuery
        ? Promise.resolve({ cards: [], hasMore: false, nextOffset: null, total: null })
        : searchPokemonCards(effectiveCardQuery),
      !boxQuery
        ? Promise.resolve([])
        : searchPokemonBoxes(boxQuery),
      !setQuery
        ? Promise.resolve([])
        : searchPokemonSets(setQuery, setSeries),
    ]);
    let cardResults =
      cardResult.status === 'fulfilled' ? cardResult.value.cards : getFallbackCards(effectiveCardQuery);
    let cardNextOffset =
      cardResult.status === 'fulfilled' ? cardResult.value.nextOffset : null;
    let cardCount =
      cardResult.status === 'fulfilled' ? cardResult.value.total : cardResults.length;
    let cardPagingError = '';

    if (cardResult.status === 'fulfilled' && cardSort !== 'default') {
      let offset = cardResult.value.nextOffset;
      while (offset !== null) {
        try {
          const page = await loadCardPageWithRetry(effectiveCardQuery, offset);
          if (page.nextOffset !== null && page.nextOffset <= offset) {
            throw new Error('Card search pagination did not advance.');
          }
          cardResults = [...cardResults, ...page.cards];
          cardNextOffset = page.nextOffset;
          cardCount = cardCount ?? page.total;
          offset = page.nextOffset;
        } catch (error) {
          console.error('Card price-sort pagination failed:', error);
          cardPagingError = 'Nepodařilo se načíst všechny karty pro seřazení podle ceny. Výsledky mohou být neúplné.';
          break;
        }
      }
      if (!cardPagingError) {
        cardCount = cardResults.length;
      }
    }

    const boxResults =
      boxResult.status === 'fulfilled' ? boxResult.value : [];
    const setResults =
      setResult.status === 'fulfilled'
        ? setResult.value
        : getFallbackSets(setQuery).filter((item) =>
          !setSeries || (item.series ?? '').toLowerCase().includes(setSeries.toLowerCase()),
        );

    let searchError = '';
    if (cardResult.status === 'rejected') {
      searchError = 'Databáze karet je teď dočasně nedostupná. Zobrazené výsledky mohou být neúplné; zkus to prosím za chvíli znovu.';
    } else if (cardPagingError) {
      searchError = cardPagingError;
    } else if (boxResult.status === 'rejected') {
      searchError = boxResult.reason instanceof Error
        ? boxResult.reason.message
        : 'Katalog zapečetěných produktů se teď nepodařilo načíst. Zkus to prosím za chvíli znovu.';
    } else if (
      !cardResults.length
      && !boxResults.length
      && !setResults.length
      && !(cardResult.status === 'fulfilled' && cardResult.value.hasMore)
    ) {
      searchError = 'Pro zadané parametry jsme žádnou kartu, set ani box nenašli.';
    }
    updateSearchState((current) => ({
      ...current,
      search: query,
      submittedSearch: query,
      setName: set,
      cardNumber: number,
      series: setSeries,
      cards: cardResults,
      boxes: boxResults,
      sets: setResults,
      nextCardOffset: cardNextOffset,
      cardTotal: cardCount,
      error: searchError,
    }));
    setIsLoading(false);
  }

  async function loadMoreCards() {
    if (isLoadingMoreCards || !activeCardQuery || nextCardOffset === null) return;

    setIsLoadingMoreCards(true);
    updateSearchState((current) => ({ ...current, error: '' }));
    try {
      const page: PokemonCardSearchPage = await searchPokemonCards(activeCardQuery, nextCardOffset);
      updateSearchState((current) => ({
        ...current,
        cards: [...current.cards, ...page.cards],
        nextCardOffset: page.nextOffset,
        cardTotal: current.cardTotal ?? page.total,
      }));
    } catch {
      updateSearchState((current) => ({
        ...current,
        error: 'Další karty se nepodařilo načíst. Zkus to prosím znovu.',
      }));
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
            onSearchChange={(value) => updateSearchState(
              (current) => ({ ...current, search: value }),
              false,
            )}
            onSubmit={searchCards}
          />
        </div>

        {hasSearched && (
          <section className="mx-auto mb-8 max-w-6xl">
            <h2 className="mb-5 text-2xl font-bold">
              Výsledky hledání pro „{submittedSearch}“
            </h2>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Kategorie výsledků">
              {[
                { id: 'all', label: 'Vše', count: allResultCount },
                { id: 'cards', label: 'Karty', count: exactCardCount },
                { id: 'boxes', label: 'Zapečetěné produkty', count: boxes.length },
                { id: 'sets', label: 'Sety', count: sets.length },
              ].map((category) => {
                const isActive = resultType === category.id;
                const count = category.count ?? '—';

                return (
                  <button
                    key={category.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => updateSearchState((current) => ({
                      ...current,
                      resultType: category.id as typeof resultType,
                    }))}
                    className={`rounded-full px-5 py-3 text-sm font-semibold transition ${
                      isActive
                        ? 'bg-white text-slate-950'
                        : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {category.label} <span className={isActive ? 'text-slate-500' : 'text-slate-400'}>({count})</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {hasSearched && (
          <SearchFilters
            setName={setName}
            cardNumber={cardNumber}
            series={series}
            cardSort={cardSort}
            availableSets={availableSets}
            availableSeries={availableSeries}
            availableCardNumbers={availableCardNumbers}
            isLoading={isLoading}
            onSetNameChange={(value) => updateSearchState(
              (current) => ({ ...current, setName: value }),
              false,
            )}
            onCardNumberChange={(value) => updateSearchState(
              (current) => ({ ...current, cardNumber: value }),
              false,
            )}
            onSeriesChange={(value) => updateSearchState(
              (current) => ({ ...current, series: value }),
              false,
            )}
            onCardSortChange={(value) => updateSearchState(
              (current) => ({ ...current, cardSort: value }),
              false,
            )}
            onClearFilters={() => updateSearchState((current) => ({
              ...current,
              setName: '',
              cardNumber: '',
              series: '',
            }), false)}
            onSubmit={searchCards}
          />
        )}

        {error && <p className="mb-8 text-center text-rose-400">{error}</p>}

        {!cards.length && !boxes.length && !sets.length && nextCardOffset === null && !error && !isLoading && (
          <div className="py-16 text-center text-slate-500">
            <p className="text-lg font-semibold text-slate-300">Vyhledej své první karty nebo sety</p>
            <p className="mt-2 text-sm">Výsledky se objeví podle zadaných parametrů.</p>
          </div>
        )}

        {(resultType === 'all' || resultType === 'cards')
          && (cards.length > 0 || nextCardOffset !== null) && (
          <section className="mb-10">
            <h3 className="mb-4 text-xl font-bold">Karty</h3>
            {cards.length > 0 && (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {sortedCards.map((card) => <PokemonCard key={card.id} card={card} />)}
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

        {(resultType === 'all' || resultType === 'sets') && sets.length > 0 && (
          <section className="mb-10">
            <h3 className="mb-4 text-xl font-bold">Sety</h3>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {sets.map((set) => <PokemonSetCard key={set.id} set={set} />)}
            </div>
          </section>
        )}

        {(resultType === 'all' || resultType === 'boxes') && boxes.length > 0 && (
          <section>
            <h3 className="mb-4 text-xl font-bold">Zapečetěné produkty</h3>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {boxes.map((box) => <PokemonBoxCard key={box.id} box={box} />)}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}