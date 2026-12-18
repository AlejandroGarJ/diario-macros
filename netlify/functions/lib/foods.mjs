// Tabla de alimentos USDA + buscador BM25 en memoria.
// ~7.800 alimentos caben de sobra en memoria (≈1 MB): no hace falta base de datos
// ni embeddings, y producción, tests y eval usan exactamente el mismo código.

const STOP = new Set(["and", "or", "with", "without", "the", "of", "in", "a", "to", "for", "from", "ns", "as"]);

// "Rice, white, long-grain, cooked" → ["rice", "white", "long", "grain", "cooked"]
export function tokenize(s) {
  return String(s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
}

// Stemmer mínimo para plurales ingleses: eggs→egg, berries→berry, tomatoes→tomato.
function stem(t) {
  if (t.length > 4 && t.endsWith("ies")) return t.slice(0, -3) + "y";
  if (t.length > 4 && t.endsWith("oes")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

// Quita ruido que no describe el alimento: "(Includes foods for USDA's Food Distribution Program)".
const clean = (d) => d.replace(/\s*\(Includes foods for [^)]*\)/gi, "").trim();

// Productos de marca ("QUAKER", "OLIVE GARDEN"): se penalizan un poco frente al genérico.
const BRAND = /\b[A-Z]{3,}\b/;

// Formas concentradas que nadie come tal cual (sopa en polvo, condensada, deshidratada):
// tienen 3-10 veces más kcal por 100 g que el plato listo. Solo salen arriba si la
// búsqueda las pide. "dry" a secas no cuenta: "rice, dry" o "oats, dry" son normales.
const CONCENTRATED = /\b(powder|powdered|dehydrated|condensed|concentrate|freeze-dried|dry mix)\b|^(Soup|Milk),.*\bdry\b/i;
// "..., powder, prepared with milk" ya está listo para tomar.
export const isConcentrated = (d) => CONCENTRATED.test(d) && !/\bprepared\b/i.test(d);
const CONCENTRATED_TERMS = new Set(["powder", "powdered", "dehydrated", "condensed", "concentrate", "freeze", "mix"].map(stem));

export class FoodIndex {
  // rows: [[fdc_id, descripción, categoría, kcal, p, c, f], ...] (por 100 g)
  constructor(rows, { k1 = 1.2, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.foods = rows.map(([id, d, cat, kcal, p, c, f]) => ({ id, d: clean(d), cat, kcal, p, c, f }));
    this.byId = new Map(this.foods.map((x) => [x.id, x]));
    this.docs = this.foods.map((x) => tokenize(x.d));
    this.avgLen = this.docs.reduce((s, d) => s + d.length, 0) / Math.max(1, this.docs.length);
    this.postings = new Map(); // término → [[docIdx, tf], ...]
    this.docs.forEach((toks, i) => {
      const tf = new Map();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      for (const [t, n] of tf) {
        if (!this.postings.has(t)) this.postings.set(t, []);
        this.postings.get(t).push([i, n]);
      }
    });
  }

  idf(t) {
    const n = this.postings.get(t)?.length || 0;
    return Math.log(1 + (this.foods.length - n + 0.5) / (n + 0.5));
  }

  // BM25. Las descripciones USDA ponen lo importante primero ("Rice, white, ..."),
  // así que un término que aparece en el primer segmento puntúa un poco más.
  search(query, k = 8) {
    if (Array.isArray(query)) return this.searchMany(query, k);
    const terms = [...new Set(tokenize(query))];
    const scores = new Map();
    for (const t of terms) {
      const idf = this.idf(t);
      for (const [i, tf] of this.postings.get(t) || []) {
        const len = this.docs[i].length;
        const s = (idf * tf * (this.k1 + 1)) / (tf + this.k1 * (1 - this.b + (this.b * len) / this.avgLen));
        scores.set(i, (scores.get(i) || 0) + s);
      }
    }
    if (terms.length) {
      const wantsConcentrated = terms.some((t) => CONCENTRATED_TERMS.has(t));
      for (const [i, s] of scores) {
        const head = tokenize(this.foods[i].d.split(",")[0]);
        let w = head.some((h) => terms.includes(h)) ? 1.25 : 1;
        if (BRAND.test(this.foods[i].d)) w *= 0.8;
        if (!wantsConcentrated && isConcentrated(this.foods[i].d)) w *= 0.5;
        scores.set(i, s * w);
      }
    }
    return [...scores]
      .sort((a, b) => b[1] - a[1] || this.docs[a[0]].length - this.docs[b[0]].length)
      .slice(0, k)
      .map(([i, score]) => ({ ...this.foods[i], score: Math.round(score * 100) / 100 }));
  }

  // Varias búsquedas para el mismo alimento (ej. una concreta y otra genérica):
  // se intercalan sus resultados sin repetir hasta llenar k.
  searchMany(queries, k = 8) {
    const lists = queries.filter(Boolean).map((q) => this.search(String(q), k));
    const out = [];
    const seen = new Set();
    for (let r = 0; out.length < k && lists.some((l) => r < l.length); r++) {
      for (const l of lists) {
        const x = l[r];
        if (x && !seen.has(x.id) && out.length < k) {
          seen.add(x.id);
          out.push(x);
        }
      }
    }
    return out;
  }

  get(id) {
    return this.byId.get(Number(id)) || null;
  }
}

// Macros de `grams` gramos de un alimento con valores por 100 g.
export function scale(food, grams) {
  const r = grams / 100;
  return {
    kcal: Math.round(food.kcal * r),
    proteina: Math.round(food.p * r),
    carbohidratos: Math.round(food.c * r),
    grasa: Math.round(food.f * r),
  };
}
