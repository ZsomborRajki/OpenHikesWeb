import { createContext } from 'svelte';
import type { MapScene } from './map-scene.svelte.ts';

/** A chart stays mounted when the shell puts it over the map or back into the panel. */
export const [useMapLayout, provideMapLayout] = createContext<{
	readonly scene: MapScene;
	readonly docked: boolean;
	measureChart: (height: number) => void;
}>();
