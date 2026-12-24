import { createContext } from 'svelte';
import type { ToggleVariants } from '@/lib/components/ui/toggle';

/** What a group's items draw themselves with. */
export const [getToggleGroupContext, setToggleGroupContext] = createContext<ToggleVariants & { spacing: number }>();
