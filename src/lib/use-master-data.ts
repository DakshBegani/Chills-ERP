"use client";

import { useEffect, useMemo, useState } from "react";
import type { ClientListParty } from "@/lib/client-list";
import type { ErpProduct } from "@/lib/products";
import { productMatchesCategory } from "@/lib/products";

type ApiPayload<T> = {
  data: T;
};

type MasterDataPayload = {
  parties: ClientListParty[];
  products: ErpProduct[];
};

const masterDataStorageKey = "chills.master-data.v1";
let masterDataPromise: Promise<MasterDataPayload> | null = null;
let masterDataSnapshot: MasterDataPayload | null = null;

function readCachedMasterData() {
  if (masterDataSnapshot) return masterDataSnapshot;
  if (typeof window === "undefined") return null;

  try {
    const raw = window.sessionStorage.getItem(masterDataStorageKey);
    if (!raw) return null;
    masterDataSnapshot = JSON.parse(raw) as MasterDataPayload;
    return masterDataSnapshot;
  } catch {
    return null;
  }
}

function writeCachedMasterData(data: MasterDataPayload) {
  masterDataSnapshot = data;
  if (typeof window === "undefined") return;

  try {
    window.sessionStorage.setItem(masterDataStorageKey, JSON.stringify(data));
  } catch {
    // Session cache is an optimization only; the API remains the source of truth.
  }
}

function loadMasterData(force = false) {
  if (force) masterDataPromise = null;

  masterDataPromise ??= fetch("/api/master-data")
    .then(async (response) => {
      if (!response.ok) throw new Error("Master data request failed.");
      const payload = (await response.json()) as ApiPayload<MasterDataPayload>;
      const data = {
        parties: Array.isArray(payload.data.parties) ? payload.data.parties : [],
        products: Array.isArray(payload.data.products) ? payload.data.products : []
      };
      writeCachedMasterData(data);
      return data;
    })
    .catch((error) => {
      masterDataPromise = null;
      throw error;
    });

  return masterDataPromise;
}

export function useMasterData() {
  const cachedData = masterDataSnapshot;
  const [parties, setParties] = useState<ClientListParty[]>(cachedData?.parties ?? []);
  const [products, setProducts] = useState<ErpProduct[]>(cachedData?.products ?? []);
  const [isLoading, setIsLoading] = useState(!cachedData);

  useEffect(() => {
    let isMounted = true;

    async function load(force = false) {
      try {
        const cached = !force ? readCachedMasterData() : null;
        if (cached && isMounted) {
          setParties(cached.parties);
          setProducts(cached.products);
          setIsLoading(false);
        }

        const data = await loadMasterData(force);

        if (!isMounted) return;
        setParties(data.parties);
        setProducts(data.products);
      } catch {
        if (!isMounted) return;
        if (!readCachedMasterData()) {
          setParties([]);
          setProducts([]);
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void load();
    const reload = () => void load(true);
    window.addEventListener("chills:party-created", reload);

    return () => {
      isMounted = false;
      window.removeEventListener("chills:party-created", reload);
    };
  }, []);

  const productCategoryTiles = useMemo(() => {
    const definitions = [
      { id: "ALL", label: "All Items", tone: "paper" as const, match: () => true },
      { id: "LARGE_CUPS", label: "Large Cups", tone: "rose" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("large cup") },
      { id: "SMALL_CUPS", label: "Small Cups", tone: "orange" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("small cup") },
      { id: "TUB_700", label: "700ml Tub", tone: "green" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("tub") },
      { id: "CHOCOBARS", label: "Chocobars", tone: "silver" as const, match: (product: ErpProduct) => /chocobar|choc-o-stick|crunchy bar/.test(product.invoicePrintName.toLowerCase()) },
      { id: "BULK", label: "Bulk", tone: "ink" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().startsWith("bulk") },
      { id: "CANDIES", label: "Candies", tone: "ink" as const, match: (product: ErpProduct) => /candy|rasila aam/.test(product.invoicePrintName.toLowerCase()) },
      { id: "CLASSY_CONES", label: "Classy Cones", tone: "blue" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("classy cone") },
      { id: "CUTIE_CONES", label: "CutieCone", tone: "rose" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("cutie cone") },
      { id: "DUOS", label: "Duos", tone: "orange" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("duo") },
      { id: "FAMILY_PACKS", label: "Family Packs 500ml", tone: "green" as const, match: (product: ErpProduct) => /family pack|family treat/.test(product.invoicePrintName.toLowerCase()) },
      { id: "KULFI", label: "Kulfi", tone: "silver" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("kulfi") },
      { id: "LA_PREMIO", label: "La Premio", tone: "ink" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("la premio") },
      { id: "MIDI_CONES", label: "Midi Cones", tone: "ink" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("midi cone") },
      { id: "NOVELTIES", label: "Novelties", tone: "blue" as const, match: (product: ErpProduct) => /sandwich|pastry|rippling|choco fiesta/.test(product.invoicePrintName.toLowerCase()) },
      { id: "PARTY_PACKS", label: "Party Packs 1 ltrs", tone: "rose" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("party pack") },
      { id: "SCHEME_PACKS", label: "Scheme Packs 1+1", tone: "orange" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("scheme") },
      { id: "SUNDAES", label: "Sundaes", tone: "green" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("sundae") },
      { id: "WUNDER_BARS", label: "Wunder Bars", tone: "silver" as const, match: (product: ErpProduct) => product.invoicePrintName.toLowerCase().includes("wunderbar") }
    ];

    return definitions
      .map(({ match, ...category }) => ({
        ...category,
        count: products.filter((product) => productMatchesCategory(product, category.id) || match(product)).length
      }))
      .filter((category) => category.id === "ALL" || category.count > 0);
  }, [products]);

  return {
    parties,
    products,
    productCategoryTiles,
    starterParty: parties.find((party) => party.name && party.name !== "1") ?? parties[0],
    starterProduct: products[0],
    isLoading
  };
}
