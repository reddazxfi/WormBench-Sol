import type { FloatingWindowState } from './WorkbenchWindowManager';
import { FLOATING_HUD_CLEARANCE } from './WorkbenchWindowManager';
import type { WorkbenchPanelDef, WorkbenchWindowId } from './workbenchPanels';

export interface WindowBounds {
  width: number;
  height: number;
}

export interface WorkbenchWindowState {
  windows: FloatingWindowState[];
  /** True when the user explicitly collapsed the pin dock while pinned windows exist. */
  pinDockUserCollapsed: boolean;
  /** True when the user explicitly opened an empty pin dock from the top bar. */
  pinDockForceOpen: boolean;
  pinnedHeights: Partial<Record<WorkbenchWindowId, number>>;
  windowSubTabs: Partial<Record<WorkbenchWindowId, string>>;
  focusPinnedTarget: { id: WorkbenchWindowId; seq: number } | null;
  zCounter: number;
}

export type WorkbenchWindowAction =
  | {
      type: 'OPEN_OR_FOCUS';
      id: WorkbenchWindowId;
      subTab?: string;
      panels: WorkbenchPanelDef[];
      bounds?: WindowBounds;
    }
  | {
      type: 'TOGGLE';
      id: WorkbenchWindowId;
      panels: WorkbenchPanelDef[];
      bounds?: WindowBounds;
    }
  | { type: 'FOCUS'; id: WorkbenchWindowId }
  | { type: 'CLOSE'; id: WorkbenchWindowId }
  | { type: 'CLOSE_ALL_FLOATING' }
  | { type: 'TOGGLE_COLLAPSE'; id: WorkbenchWindowId }
  | { type: 'TOGGLE_PIN'; id: WorkbenchWindowId }
  | { type: 'TOGGLE_PIN_DOCK' }
  | { type: 'SET_PIN_DOCK_OPEN'; open: boolean }
  | {
      type: 'MOVE';
      id: WorkbenchWindowId;
      x: number;
      y: number;
      panels: WorkbenchPanelDef[];
      bounds?: WindowBounds;
    }
  | {
      type: 'RESIZE';
      id: WorkbenchWindowId;
      patch: { width?: number; height?: number; x?: number; pinnedHeight?: number };
      panels: WorkbenchPanelDef[];
      bounds?: WindowBounds;
    }
  | { type: 'RECLAMP'; panels: WorkbenchPanelDef[]; bounds: WindowBounds }
  | { type: 'CASCADE'; panels: WorkbenchPanelDef[]; bounds?: WindowBounds }
  | { type: 'PRUNE'; validIds: Set<WorkbenchWindowId> }
  | { type: 'SET_SUB_TAB'; id: WorkbenchWindowId; subTab: string };

/** Derived pin-dock visibility — eliminates manual `pinDockOpen` desyncs on prune/close. */
export function isPinDockOpen(state: WorkbenchWindowState): boolean {
  const hasPinned = state.windows.some((w) => w.pinned);
  return hasPinned ? !state.pinDockUserCollapsed : state.pinDockForceOpen;
}

export function loadSavedPinnedHeights(): Partial<Record<WorkbenchWindowId, number>> {
  try {
    const raw = localStorage.getItem('wf_pinned_heights');
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Partial<Record<WorkbenchWindowId, number>> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 120 && v <= 900) {
        out[k as WorkbenchWindowId] = Math.round(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function savePinnedHeights(heights: Partial<Record<WorkbenchWindowId, number>>): void {
  try {
    localStorage.setItem('wf_pinned_heights', JSON.stringify(heights));
  } catch {
    // Ignore storage write failures (private mode / quota)
  }
}

export function createInitialWindowState(): WorkbenchWindowState {
  return {
    windows: [],
    pinDockUserCollapsed: false,
    pinDockForceOpen: false,
    pinnedHeights: loadSavedPinnedHeights(),
    windowSubTabs: {},
    focusPinnedTarget: null,
    zCounter: 30,
  };
}

/** Tool windows pin into the side dock by default; Lua & Bundle Export floats unless pinned. */
function defaultPinnedFor(id: WorkbenchWindowId): boolean {
  return id !== 'code';
}

function defaultWidthFor(id: WorkbenchWindowId, panels: WorkbenchPanelDef[]): number {
  const meta = panels.find((p) => p.id === id);
  return meta?.defaultSize === 'wide' ? 620 : 400;
}

function clampPos(x: number, y: number, wPx: number, bounds?: WindowBounds): { x: number; y: number } {
  const effW = bounds ? Math.min(wPx, Math.max(240, bounds.width - 24)) : wPx;
  const maxX = bounds ? Math.max(12, bounds.width - effW - 12) : 640;
  const maxY = bounds
    ? Math.max(12, bounds.height - FLOATING_HUD_CLEARANCE - 180)
    : 420;
  return {
    x: Math.max(12, Math.min(maxX, x)),
    y: Math.max(12, Math.min(maxY, y)),
  };
}

function defaultSpawnPos(
  id: WorkbenchWindowId,
  count: number,
  panels: WorkbenchPanelDef[],
  bounds?: WindowBounds,
): { x: number; y: number } {
  const wPx = defaultWidthFor(id, panels);
  const baseX = bounds ? Math.max(12, bounds.width - Math.min(wPx, bounds.width - 24) - 16) : 420;
  return clampPos(baseX - (count % 6) * 24, 56 + (count % 5) * 22, wPx, bounds);
}

function nextFocusTarget(
  prev: WorkbenchWindowState['focusPinnedTarget'],
  id: WorkbenchWindowId,
): { id: WorkbenchWindowId; seq: number } {
  return { id, seq: (prev?.seq ?? 0) + 1 };
}

export function workbenchWindowReducer(
  state: WorkbenchWindowState,
  action: WorkbenchWindowAction,
): WorkbenchWindowState {
  switch (action.type) {
    case 'SET_SUB_TAB': {
      if (state.windowSubTabs[action.id] === action.subTab) return state;
      return {
        ...state,
        windowSubTabs: { ...state.windowSubTabs, [action.id]: action.subTab },
      };
    }

    case 'OPEN_OR_FOCUS': {
      const nextZ = state.zCounter + 1;
      const windowSubTabs = action.subTab
        ? { ...state.windowSubTabs, [action.id]: action.subTab }
        : state.windowSubTabs;
      const existing = state.windows.find((w) => w.id === action.id);
      if (existing) {
        return {
          ...state,
          zCounter: nextZ,
          windowSubTabs,
          pinDockUserCollapsed: existing.pinned ? false : state.pinDockUserCollapsed,
          focusPinnedTarget: existing.pinned
            ? nextFocusTarget(state.focusPinnedTarget, action.id)
            : state.focusPinnedTarget,
          windows: state.windows.map((w) =>
            w.id === action.id ? { ...w, collapsed: false, z: nextZ } : w,
          ),
        };
      }
      const pinned = defaultPinnedFor(action.id);
      const pos = defaultSpawnPos(action.id, state.windows.length, action.panels, action.bounds);
      return {
        ...state,
        zCounter: nextZ,
        windowSubTabs,
        pinDockUserCollapsed: pinned ? false : state.pinDockUserCollapsed,
        focusPinnedTarget: pinned
          ? nextFocusTarget(state.focusPinnedTarget, action.id)
          : state.focusPinnedTarget,
        windows: [
          ...state.windows,
          {
            id: action.id,
            x: pos.x,
            y: pos.y,
            z: nextZ,
            collapsed: false,
            pinned,
            pinnedHeight: state.pinnedHeights[action.id],
          },
        ],
      };
    }

    case 'TOGGLE': {
      const nextZ = state.zCounter + 1;
      const exists = state.windows.find((w) => w.id === action.id);
      if (exists) {
        const dockOpen = isPinDockOpen(state);
        if (exists.pinned && (!dockOpen || exists.collapsed)) {
          return {
            ...state,
            zCounter: nextZ,
            pinDockUserCollapsed: false,
            focusPinnedTarget: nextFocusTarget(state.focusPinnedTarget, action.id),
            windows: state.windows.map((w) =>
              w.id === action.id ? { ...w, collapsed: false, z: nextZ } : w,
            ),
          };
        }
        const nextWindows = state.windows.filter((w) => w.id !== action.id);
        const remainingPinned = nextWindows.some((w) => w.pinned);
        return {
          ...state,
          windows: nextWindows,
          pinDockForceOpen: remainingPinned ? state.pinDockForceOpen : false,
        };
      }
      const pinned = defaultPinnedFor(action.id);
      const pos = defaultSpawnPos(action.id, state.windows.length, action.panels, action.bounds);
      return {
        ...state,
        zCounter: nextZ,
        pinDockUserCollapsed: pinned ? false : state.pinDockUserCollapsed,
        focusPinnedTarget: pinned
          ? nextFocusTarget(state.focusPinnedTarget, action.id)
          : state.focusPinnedTarget,
        windows: [
          ...state.windows,
          {
            id: action.id,
            x: pos.x,
            y: pos.y,
            z: nextZ,
            collapsed: false,
            pinned,
            pinnedHeight: state.pinnedHeights[action.id],
          },
        ],
      };
    }

    case 'FOCUS': {
      const target = state.windows.find((w) => w.id === action.id);
      if (!target) return state;
      const topZ = state.windows.reduce((m, w) => Math.max(m, w.z), 0);
      const countAtTop = state.windows.filter((w) => w.z === topZ).length;
      if (target.z === topZ && countAtTop === 1) return state;
      const nextZ = Math.max(state.zCounter + 1, topZ + 1);
      return {
        ...state,
        zCounter: nextZ,
        windows: state.windows.map((w) => (w.id === action.id ? { ...w, z: nextZ } : w)),
      };
    }

    case 'CLOSE': {
      if (!state.windows.some((w) => w.id === action.id)) return state;
      const nextWindows = state.windows.filter((w) => w.id !== action.id);
      const remainingPinned = nextWindows.some((w) => w.pinned);
      return {
        ...state,
        windows: nextWindows,
        pinDockForceOpen: remainingPinned ? state.pinDockForceOpen : false,
      };
    }

    case 'CLOSE_ALL_FLOATING': {
      if (!state.windows.some((w) => !w.pinned)) return state;
      return {
        ...state,
        windows: state.windows.filter((w) => w.pinned),
      };
    }

    case 'TOGGLE_COLLAPSE': {
      return {
        ...state,
        windows: state.windows.map((w) =>
          w.id === action.id ? { ...w, collapsed: !w.collapsed } : w,
        ),
      };
    }

    case 'TOGGLE_PIN': {
      const target = state.windows.find((w) => w.id === action.id);
      if (!target) return state;
      const becomingPinned = !target.pinned;
      const nextWindows = state.windows.map((w) =>
        w.id === action.id
          ? {
              ...w,
              pinned: becomingPinned,
              collapsed: false,
              pinnedHeight: w.pinnedHeight ?? state.pinnedHeights[action.id],
            }
          : w,
      );
      const remainingPinned = nextWindows.some((w) => w.pinned);
      return {
        ...state,
        windows: nextWindows,
        pinDockUserCollapsed: becomingPinned ? false : state.pinDockUserCollapsed,
        pinDockForceOpen: remainingPinned ? state.pinDockForceOpen : false,
        focusPinnedTarget: becomingPinned
          ? nextFocusTarget(state.focusPinnedTarget, action.id)
          : state.focusPinnedTarget,
      };
    }

    case 'TOGGLE_PIN_DOCK': {
      const hasPinned = state.windows.some((w) => w.pinned);
      if (hasPinned) {
        return { ...state, pinDockUserCollapsed: !state.pinDockUserCollapsed };
      }
      return { ...state, pinDockForceOpen: !state.pinDockForceOpen };
    }

    case 'SET_PIN_DOCK_OPEN': {
      const hasPinned = state.windows.some((w) => w.pinned);
      if (hasPinned) {
        if (state.pinDockUserCollapsed === !action.open) return state;
        return { ...state, pinDockUserCollapsed: !action.open };
      }
      if (state.pinDockForceOpen === action.open) return state;
      return { ...state, pinDockForceOpen: action.open };
    }

    case 'MOVE': {
      let changed = false;
      const nextWindows = state.windows.map((w) => {
        if (w.id !== action.id) return w;
        const wPx = w.width ?? defaultWidthFor(action.id, action.panels);
        const pos = clampPos(action.x, action.y, wPx, action.bounds);
        if (pos.x === w.x && pos.y === w.y) return w;
        changed = true;
        return { ...w, x: pos.x, y: pos.y };
      });
      return changed ? { ...state, windows: nextWindows } : state;
    }

    case 'RESIZE': {
      if ('pinnedHeight' in action.patch) {
        const nextPinnedH =
          action.patch.pinnedHeight !== undefined
            ? Math.max(120, Math.min(900, Math.round(action.patch.pinnedHeight)))
            : undefined;
        let nextHeights = state.pinnedHeights;
        if (nextPinnedH === undefined) {
          if (action.id in state.pinnedHeights) {
            nextHeights = { ...state.pinnedHeights };
            delete nextHeights[action.id];
          }
        } else if (state.pinnedHeights[action.id] !== nextPinnedH) {
          nextHeights = { ...state.pinnedHeights, [action.id]: nextPinnedH };
        }
        let changed = nextHeights !== state.pinnedHeights;
        const nextWindows = state.windows.map((w) => {
          if (w.id !== action.id || w.pinnedHeight === nextPinnedH) return w;
          changed = true;
          return { ...w, pinnedHeight: nextPinnedH };
        });
        return changed ? { ...state, pinnedHeights: nextHeights, windows: nextWindows } : state;
      }

      let changed = false;
      const nextWindows = state.windows.map((w) => {
        if (w.id !== action.id) return w;
        const curW = w.width ?? defaultWidthFor(action.id, action.panels);
        const maxW = action.bounds ? Math.max(360, action.bounds.width - 24) : 1100;
        const nextW =
          action.patch.width !== undefined
            ? Math.max(340, Math.min(maxW, Math.round(action.patch.width)))
            : curW;
        const maxH = action.bounds
          ? Math.max(200, action.bounds.height - Math.round(w.y) - FLOATING_HUD_CLEARANCE)
          : 640;
        const nextH =
          'height' in action.patch
            ? action.patch.height !== undefined
              ? Math.max(200, Math.min(maxH, Math.round(action.patch.height)))
              : undefined
            : w.height;
        const pos = clampPos(
          action.patch.x !== undefined ? action.patch.x : w.x,
          w.y,
          nextW,
          action.bounds,
        );
        if (pos.x === w.x && pos.y === w.y && nextW === w.width && nextH === w.height) return w;
        changed = true;
        return { ...w, width: nextW, height: nextH, x: pos.x, y: pos.y };
      });
      return changed ? { ...state, windows: nextWindows } : state;
    }

    case 'RECLAMP': {
      if (state.windows.length === 0) return state;
      let changed = false;
      const nextWindows = state.windows.map((w) => {
        if (w.pinned) return w;
        const defaultW = defaultWidthFor(w.id, action.panels);
        const maxW = Math.max(340, action.bounds.width - 24);
        const nextW = w.width !== undefined ? Math.max(340, Math.min(maxW, w.width)) : w.width;
        const effW = nextW ?? defaultW;
        const pos = clampPos(w.x, w.y, effW, action.bounds);
        const maxH = Math.max(
          200,
          action.bounds.height - Math.round(pos.y) - FLOATING_HUD_CLEARANCE,
        );
        const nextH =
          w.height !== undefined ? Math.max(180, Math.min(maxH, w.height)) : undefined;
        if (pos.x !== w.x || pos.y !== w.y || nextW !== w.width || nextH !== w.height) {
          changed = true;
          return { ...w, x: pos.x, y: pos.y, width: nextW, height: nextH };
        }
        return w;
      });
      return changed ? { ...state, windows: nextWindows } : state;
    }

    case 'CASCADE': {
      let floatIdx = 0;
      let zCounter = Math.max(state.zCounter, 30);
      const nextWindows = state.windows.map((w) => {
        if (w.pinned) return w;
        const pos = defaultSpawnPos(w.id, floatIdx, action.panels, action.bounds);
        const z = 30 + floatIdx;
        floatIdx += 1;
        zCounter = Math.max(zCounter, z);
        return { ...w, x: pos.x, y: pos.y, z, collapsed: false };
      });
      return { ...state, zCounter, windows: nextWindows };
    }

    case 'PRUNE': {
      const hasInvalid = state.windows.some((w) => !action.validIds.has(w.id));
      if (!hasInvalid) return state;
      const nextWindows = state.windows.filter((w) => action.validIds.has(w.id));
      const remainingPinned = nextWindows.some((w) => w.pinned);
      return {
        ...state,
        windows: nextWindows,
        pinDockForceOpen: remainingPinned ? state.pinDockForceOpen : false,
      };
    }

    default:
      return state;
  }
}
