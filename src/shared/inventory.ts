export const inventoryRoles = {
  review: { label: 'Private review date', type: 'date' },
  warranty: { label: 'Warranty review date', type: 'date' },
  hold: { label: 'Hold / exception', type: 'boolean' },
  signature: { label: 'Recorded signature status', type: 'string' },
} as const;
export type InventoryRole = keyof typeof inventoryRoles;
export type InventorySelection = Partial<Record<InventoryRole, number>>;
export interface InventoryItem {
  id: number;
  title: string;
  url: string;
  modified: string;
  values: Partial<Record<InventoryRole, string | boolean | null>>;
}
export interface InventoryReview {
  at: string;
  preview: boolean;
  previewToken?: string;
  rebuilt: boolean;
  total: number;
  added: number;
  changed: number;
  unavailable: number;
  duplicates: InventoryItem[][];
  reviews: InventoryItem[];
}
export interface InventoryOptions {
  fields: { id: number; name: string; data_type: string }[];
  snapshotDigest: string;
  selection: InventorySelection;
  rebuild: boolean;
}
