export type ProviderId =
  | "tesla"
  | "joya"
  | "ecarup"
  | "shell"
  | "migrol"
  | "avia"
  | "ionity"
  | "fastned"
  | "electra"
  | "powerup"
  | "ekz"
  | "eponet"
  | "sintio"
  | "lidl"
  | "evlink"
  | "porsche"
  | "other";

export type PriceWindow = {
  start: string;
  end: string;
  priceKwh: number;
  days?: string[];
};

export type Station = {
  id: string;
  provider: ProviderId;
  providerLabel: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  powerKw: number | null;
  plugs: string[];
  available: number;
  total: number;
  priceKwh: number | null;
  fees: string[];
  tou: PriceWindow[];
  priceUpdatedAt: string | null;
  priceSource: string;
  mapsUrl: string;
};

export type Snapshot = {
  generatedAt: string;
  sources: {
    ocpiLocations: number;
    ocpiTariffs: number;
    teslaSites: number;
    teslaPriceUpdatedAt: string | null;
    teslaPriceSource: string;
  };
  stations: Station[];
};

export type Filters = {
  providers: Record<ProviderId, boolean>;
  dcOnly: boolean;
  freeOnly: boolean;
  showUnknown: boolean;
  maxPrice: number;
  query: string;
};

export type PlaceSuggestion = {
  id: string;
  label: string;
  lat: number;
  lng: number;
};
