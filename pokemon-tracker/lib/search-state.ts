'use client';

import { useSyncExternalStore } from 'react';
import type { PokemonBox, PokemonSet } from '@/types/box';
import type { PokemonCard as PokemonCardData } from '@/types/pokemon';

type SearchState = {
  search: string;
  submittedSearch: string;
  cardSort: 'default' | 'price-asc' | 'price-desc';
  setName: string;
  cardNumber: string;
  series: string;
  resultType: 'all' | 'cards' | 'sets' | 'boxes';
  cards: PokemonCardData[];
  boxes: PokemonBox[];
  sets: PokemonSet[];
  activeCardQuery: string;
  nextCardOffset: number | null;
  cardTotal: number | null;
  error: string;
};

const searchStateKey = 'pokemon-tracker-search-state';
const emptySearchState: SearchState = {
  search: '',
  submittedSearch: '',
  cardSort: 'default',
  setName: '',
  cardNumber: '',
  series: '',
  resultType: 'all',
  cards: [],
  boxes: [],
  sets: [],
  activeCardQuery: '',
  nextCardOffset: null,
  cardTotal: null,
  error: '',
};

function isSearchState(value: unknown): value is SearchState {
  if (typeof value !== 'object' || value === null) return false;
  const state = value as Partial<SearchState>;
  return typeof state.search === 'string'
    && (typeof state.submittedSearch === 'string' || state.submittedSearch === undefined)
    && (
      state.cardSort === 'default'
      || state.cardSort === 'price-asc'
      || state.cardSort === 'price-desc'
      || state.cardSort === undefined
    )
    && typeof state.setName === 'string'
    && typeof state.cardNumber === 'string'
    && typeof state.series === 'string'
    && (
      state.resultType === 'all'
      || state.resultType === 'cards'
      || state.resultType === 'sets'
      || state.resultType === 'boxes'
    )
    && Array.isArray(state.cards)
    && Array.isArray(state.boxes)
    && Array.isArray(state.sets)
    && typeof state.activeCardQuery === 'string'
    && (typeof state.nextCardOffset === 'number' || state.nextCardOffset === null)
    && (typeof state.cardTotal === 'number' || state.cardTotal === null || state.cardTotal === undefined)
    && typeof state.error === 'string';
}

function readSearchState(): SearchState {
  if (typeof window === 'undefined') return emptySearchState;

  let savedState: string | null;
  try {
    savedState = window.sessionStorage.getItem(searchStateKey);
  } catch (error) {
    console.error('Could not read saved card search state:', error);
    return emptySearchState;
  }

  if (!savedState) return emptySearchState;

  try {
    const parsedState: unknown = JSON.parse(savedState);
    if (isSearchState(parsedState)) {
      return {
        ...parsedState,
        submittedSearch: parsedState.submittedSearch ?? parsedState.search,
        cardSort: parsedState.cardSort ?? 'default',
        cardTotal: parsedState.cardTotal ?? null,
      };
    }
  } catch (error) {
    console.error('Could not parse saved card search state:', error);
  }

  window.sessionStorage.removeItem(searchStateKey);
  return emptySearchState;
}

let searchState = readSearchState();
const searchStateListeners = new Set<() => void>();

function notifySearchStateListeners() {
  searchStateListeners.forEach((listener) => listener());
}

function subscribeToSearchState(listener: () => void) {
  searchStateListeners.add(listener);
  return () => searchStateListeners.delete(listener);
}

function getSearchStateSnapshot() {
  return searchState;
}

function getServerSearchStateSnapshot() {
  return emptySearchState;
}

export function useSearchState() {
  return useSyncExternalStore(
    subscribeToSearchState,
    getSearchStateSnapshot,
    getServerSearchStateSnapshot,
  );
}

export function updateSearchState(update: (current: SearchState) => SearchState, persist = true) {
  searchState = update(searchState);

  if (persist) {
    try {
      window.sessionStorage.setItem(searchStateKey, JSON.stringify(searchState));
    } catch (error) {
      console.error('Could not save card search state:', error);
    }
  }

  notifySearchStateListeners();
}

export function resetSearchState() {
  searchState = emptySearchState;

  try {
    window.sessionStorage.removeItem(searchStateKey);
  } catch (error) {
    console.error('Could not clear saved card search state:', error);
  }

  notifySearchStateListeners();
}
