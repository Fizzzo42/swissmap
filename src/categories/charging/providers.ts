import type { ProviderId } from "./types";

export const PROVIDERS: { id: ProviderId; label: string; defaultOn: boolean }[] = [
  { id: "tesla", label: "Tesla", defaultOn: true },
  { id: "joya", label: "JOYA", defaultOn: true },
  { id: "ecarup", label: "eCarUp", defaultOn: true },
  { id: "shell", label: "Shell", defaultOn: true },
  { id: "migrol", label: "Migrol", defaultOn: true },
  { id: "avia", label: "AVIA", defaultOn: true },
  { id: "ionity", label: "Ionity", defaultOn: true },
  { id: "fastned", label: "Fastned", defaultOn: true },
  { id: "electra", label: "Electra", defaultOn: true },
  { id: "powerup", label: "PowerUp", defaultOn: true },
  { id: "ekz", label: "EKZ", defaultOn: true },
  { id: "eponet", label: "Eponet", defaultOn: true },
  { id: "sintio", label: "Sintio", defaultOn: true },
  { id: "lidl", label: "Lidl", defaultOn: true },
  { id: "evlink", label: "Evlink", defaultOn: true },
  { id: "porsche", label: "Porsche", defaultOn: true },
  { id: "other", label: "Other", defaultOn: false },
];

export function defaultProviderFilters(): Record<ProviderId, boolean> {
  return Object.fromEntries(PROVIDERS.map((provider) => [provider.id, provider.defaultOn])) as Record<
    ProviderId,
    boolean
  >;
}
