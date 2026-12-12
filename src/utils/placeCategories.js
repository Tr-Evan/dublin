/**
 * Catégories d'adresses.
 *
 * `places.kind` (contrainte SQL : visite | food | pub) désigne la rubrique ;
 * `places.category` (texte libre) porte la catégorie affichée, par défaut ou créée sur le voyage.
 * Une catégorie personnalisée existe tant qu'au moins une adresse du voyage l'utilise.
 */
export const PLACE_KINDS = [
  { value: "visite", label: "Visites", path: "visites" },
  { value: "food", label: "Tables", path: "food" },
  { value: "pub", label: "Sorties", path: "pubs" },
];

export const DEFAULT_CATEGORIES = [
  { label: "Visite & Monument", kind: "visite" },
  { label: "Restaurant & Café", kind: "food" },
  { label: "Bar & Sortie", kind: "pub" },
];

/** Comparaison insensible à la casse, aux accents et aux espaces superflus. */
export function normalizeText(value) {
  return (value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/g, " ").trim().toLocaleLowerCase("fr");
}

export function getKindLabel(kind) {
  return PLACE_KINDS.find((item) => item.value === kind)?.label ?? "";
}

/**
 * Catégories proposées : les trois par défaut, puis celles déjà créées sur le voyage.
 * @param {Array<{kind:string, category:string}>} rows adresses du voyage
 */
export function buildCategoryOptions(rows) {
  const defaults = new Set(DEFAULT_CATEGORIES.map(({ label }) => normalizeText(label)));
  const custom = new Map();
  for (const { kind, category } of rows) {
    const key = normalizeText(category);
    if (!key || defaults.has(key)) continue;
    const entry = custom.get(key) ?? { label: category.trim(), kinds: {} };
    entry.kinds[kind] = (entry.kinds[kind] ?? 0) + 1;
    custom.set(key, entry);
  }

  return [
    ...DEFAULT_CATEGORIES.map((category) => ({ ...category, isDefault: true })),
    ...[...custom.values()]
      // Une même catégorie utilisée dans plusieurs rubriques suit la plus fréquente.
      .map(({ label, kinds }) => ({ label, kind: Object.entries(kinds).sort((a, b) => b[1] - a[1])[0][0], isDefault: false }))
      .sort((first, second) => first.label.localeCompare(second.label, "fr")),
  ];
}
