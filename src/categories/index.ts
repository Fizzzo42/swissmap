import charging from "./charging";
import coworking from "./coworking";
import padel from "./padel";
import therme from "./therme";
import type { Category } from "./types";

// Register new categories here. Order = order in the switcher.
export const CATEGORIES: Category[] = [charging, therme, padel, coworking];
export const DEFAULT_CATEGORY = CATEGORIES[0].id;
export const getCategory = (id: string | null) => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0];
