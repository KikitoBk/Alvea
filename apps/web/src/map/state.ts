import { create } from 'zustand';

/** What the menus ask of the map that is open. Not kept. Apart from the map: the start needs nothing of it. */
export const useMapUi = create<{ /** The type of what one is about to put on it, by touching it. */ adding: string | null }>(() => ({ adding: null }));
/** Made with a place by touching the map, when one is on it. */
export const PUT_ON_MAP = new Set(['document', 'task', 'event', 'note', 'decision']);
