import clientListParties from "../../data/client-list-parties.json";

export type ClientListParty = {
  partyNumber: string;
  name: string;
  contactPerson: string;
  phone: string;
  whatsapp: string;
  billingAddress: string;
  deliveryAddress: string;
  gstNumber: string;
  category: "RETAILER" | "DISTRIBUTOR" | "DEALER" | "OTHER";
  sourceCategory: string;
  beatCode: string;
  routeCode: string;
  creditLimit: number;
  openingBalance: number;
  isActive: boolean;
};

export const importedClientParties = clientListParties as ClientListParty[];

export const clientImportSummary = {
  totalParties: importedClientParties.length,
  totalRoutes: new Set(importedClientParties.map((party) => party.routeCode)).size,
  missingPhoneCount: importedClientParties.filter((party) => !party.phone).length,
  categoryCounts: importedClientParties.reduce<Record<string, number>>((counts, party) => {
    counts[party.category] = (counts[party.category] ?? 0) + 1;
    return counts;
  }, {})
};
