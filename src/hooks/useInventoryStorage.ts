import { useEffect } from "react";
import {
  ColumnDefinition,
  Facility,
  InventoryItem,
  Room,
} from "../types/inventory";

export const STORAGE_KEY_ROOMS = "km100_inventory_rooms_v1";
export const STORAGE_KEY_ITEMS = "km100_inventory_items_v1";
export const STORAGE_KEY_COLUMNS = "km100_inventory_columns_v1";
export const STORAGE_KEY_HIDDEN_COLS = "km100_hidden_columns_v1";
export const STORAGE_KEY_FACILITIES = "km100_facilities_v1";
export const STORAGE_KEY_TUTORIAL_COMPLETED = "km100_tutorial_completed_v1";

export function readStoredArray<T>(
  key: string,
  fallback: T[],
  requireNonEmpty = true,
): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && (!requireNonEmpty || parsed.length > 0)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage read/parse errors
  }
  return fallback;
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Synchronizes core inventory state to localStorage with debounced item writes.
 */
export function useInventoryStorageSync(params: {
  facilities: Facility[];
  rooms: Room[];
  items: InventoryItem[];
  columns: ColumnDefinition[];
  hiddenColumnIds: string[];
}): void {
  const { facilities, rooms, items, columns, hiddenColumnIds } = params;

  useEffect(() => {
    safeWriteJson(STORAGE_KEY_ROOMS, rooms);
  }, [rooms]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      safeWriteJson(STORAGE_KEY_ITEMS, items);
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [items]);

  useEffect(() => {
    safeWriteJson(STORAGE_KEY_COLUMNS, columns);
  }, [columns]);

  useEffect(() => {
    safeWriteJson(STORAGE_KEY_HIDDEN_COLS, hiddenColumnIds);
  }, [hiddenColumnIds]);

  useEffect(() => {
    safeWriteJson(STORAGE_KEY_FACILITIES, facilities);
  }, [facilities]);
}
