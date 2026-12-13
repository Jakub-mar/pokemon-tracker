'use client';

import { useSyncExternalStore } from 'react';
import type { PokemonBox } from '@/types/box';
import type { PokemonCard as PokemonCardData } from '@/types/pokemon';

type SearchState = {
  search: string;
  cards: PokemonCardData[];
  boxes: PokemonBox[];
  activeCardQuery: string;
  nextCardOffset: number | null;
  error: string;
};

const searchStateKey = 'pokemon-tracker-search-state';
const emptySearchState: SearchState = {
  search: '',
  cards: [],
  boxes: [],
  activeCardQuery: '',
  nextCardOffset: null,
  error: '',
};

function isSearchState(value: unknown): value is SearchState {
  if (typeof value !== 'object' || value === null) return false;
  const state = value as Partial<SearchState>;
  return typeof state.search === 'string'
    && Array.isArray(state.cards)
    && Array.isArray(state.boxes)
    && typeof state.activeCardQuery === 'string'
    && (typeof state.nextCardOffset === 'number' || state.nextCardOffset === null)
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
    if (isSearchState(parsedState)) return parsedState;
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
