import { createContext, type Snippet } from 'svelte';

/** A screen can offer a second column. The shell decides whether it fits. */
export const [useCompanion, provideCompanion] = createContext<(column?: Snippet) => void>();
