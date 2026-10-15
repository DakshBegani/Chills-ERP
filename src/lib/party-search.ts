import type { ClientListParty } from "@/lib/client-list";

function normalizeSearch(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function partySearchText(party: ClientListParty) {
  return normalizeSearch([
    party.name,
    party.contactPerson ?? "",
    party.partyNumber,
    party.phone,
    party.whatsapp ?? "",
    party.beatCode,
    party.routeCode,
    party.billingAddress
  ].join(" "));
}

function scoreParty(party: ClientListParty, query: string) {
  const normalizedQuery = normalizeSearch(query);
  if (!normalizedQuery) return 1;

  const text = partySearchText(party);
  const compactText = text.replace(/\s/g, "");
  const compactQuery = normalizedQuery.replace(/\s/g, "");
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);

  if (!tokens.every((token) => text.includes(token) || compactText.includes(token))) {
    return 0;
  }

  let score = 10;
  if (text.startsWith(normalizedQuery) || normalizeSearch(party.name).startsWith(normalizedQuery)) score += 20;
  if (compactText.includes(compactQuery)) score += 8;
  score += tokens.filter((token) => normalizeSearch(party.name).includes(token)).length * 2;
  return score;
}

export function rankedPartyOptions(parties: ClientListParty[], query: string, limit = 80) {
  return parties
    .filter((party) => party.name && party.name !== "1")
    .map((party, index) => ({ party, index, score: scoreParty(party, query) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((item) => item.party);
}

export function ensureSelectedPartyOption(options: ClientListParty[], selectedParty?: ClientListParty) {
  if (!selectedParty || options.some((party) => party.partyNumber === selectedParty.partyNumber)) {
    return options;
  }

  return [selectedParty, ...options];
}
