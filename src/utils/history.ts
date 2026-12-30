/**
 * Pure immutable undo/redo history stack with optional time-window coalescing.
 * Preserves object references (such as `File` and `blob:` preview URLs) by
 * keeping live state references instead of JSON-serializing snapshots.
 */

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  lastCommitAt: number;
  lastCoalesceKey: string | null;
}

export interface CommitOptions {
  /** Identical keys committed within `coalesceMs` fold into the same undo step. */
  coalesceKey?: string;
  coalesceMs?: number;
  maxPast?: number;
  now?: number;
}

export function createHistory<T>(initial: T): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
    lastCommitAt: 0,
    lastCoalesceKey: null,
  };
}

export function commitHistory<T>(
  state: HistoryState<T>,
  next: T,
  opts?: CommitOptions,
): HistoryState<T> {
  if (Object.is(next, state.present)) return state;
  const now = opts?.now ?? Date.now();
  const coalesceMs = opts?.coalesceMs ?? 600;
  const maxPast = Math.max(1, opts?.maxPast ?? 50);
  const key = opts?.coalesceKey ?? null;

  if (
    key !== null &&
    key === state.lastCoalesceKey &&
    state.past.length > 0 &&
    now - state.lastCommitAt <= coalesceMs
  ) {
    return {
      past: state.past,
      present: next,
      future: [],
      lastCommitAt: now,
      lastCoalesceKey: key,
    };
  }

  const nextPast =
    state.past.length >= maxPast
      ? [...state.past.slice(state.past.length - maxPast + 1), state.present]
      : [...state.past, state.present];

  return {
    past: nextPast,
    present: next,
    future: [],
    lastCommitAt: now,
    lastCoalesceKey: key,
  };
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    lastCommitAt: 0,
    lastCoalesceKey: null,
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) return state;
  const [next, ...rest] = state.future;
  return {
    past: [...state.past, state.present],
    present: next,
    future: rest,
    lastCommitAt: 0,
    lastCoalesceKey: null,
  };
}

export function canUndo<T>(state: HistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canRedo<T>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}
