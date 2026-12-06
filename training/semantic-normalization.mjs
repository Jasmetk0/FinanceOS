// Shared pure text normalization, independent of corpus and evaluation fixtures.
export const normalizeSemanticQuestion=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/gu," ").trim();
