// Mantenimiento estimado: la misma regresión lineal del notebook ml/peso_regresion.ipynb,
// en JS para que corra en el navegador con las filas de la vista daily_log (sin servidor,
// sin Python, y los datos no salen de Supabase → navegador).
//
//   cambio_peso (kg, media de la semana siguiente − media de esta) = w · kcal_media (kcal/día) + b
//   mantenimiento = las kcal con las que cambio_peso = 0  →  −b / w
//
// Con una sola feature, mínimos cuadrados tiene solución cerrada (lo mismo que hace
// LinearRegression de scikit-learn), así que no hace falta ninguna librería.

export const KCAL_POR_KG = 7700;
export const W_TEORICA = 7 / KCAL_POR_KG; // kg/semana por cada kcal/día de más (≈ 0,00091)

export const REGLAS = {
  maxSinMacros: 2, // un día con más alimentos sin macros tiene las kcal infravaloradas: no cuenta
  minDiasComida: 4, // días con comida apuntada para que una semana valga
  minDiasPeso: 3, // pesajes en la semana (y en la siguiente, que es la que da el cambio)
  minSemanas: 6, // semanas válidas para entrenar
  maxSemanas: 12, // solo las más recientes: el mantenimiento cambia si cambia tu peso
  ventanaSemanas: 26, // y nunca más antiguas que esto (medio año)
  minRangoKcal: 300, // si todas las semanas comes casi lo mismo, no hay recta que ajustar
  wMin: W_TEORICA / 3, // pendientes creíbles: fuera de este rango los datos aún no cuadran
  wMax: W_TEORICA * 3,
};

const DIA = 86400000;
const fecha = (iso) => new Date(iso + "T00:00:00Z");
const isoDe = (d) => d.toISOString().slice(0, 10);
export const sumarDias = (iso, n) => isoDe(new Date(fecha(iso).getTime() + n * DIA));

// Lunes de la semana de un día "AAAA-MM-DD" (semanas de lunes a domingo, como en el notebook).
export function lunes(iso) {
  const d = fecha(iso);
  return sumarDias(iso, -((d.getUTCDay() + 6) % 7));
}

// Primer día que mira el modelo: con pedir a daily_log desde aquí basta.
export const desde = (hoy, reglas = REGLAS) => sumarDias(lunes(hoy), -7 * reglas.ventanaSemanas);

const media = (a) => a.reduce((s, x) => s + x, 0) / a.length;

// Filas diarias → semanas con kcal_media, peso_medio y cambio_peso (y).
// Solo semanas ya terminadas: la semana en curso daría una media a medias.
export function semanas(filas, hoy, reglas = REGLAS) {
  const porSemana = new Map();
  for (const f of filas) {
    const s = lunes(f.day);
    if (!porSemana.has(s)) porSemana.set(s, { kcal: [], peso: [] });
    const g = porSemana.get(s);
    if (f.weight_kg != null) g.peso.push(Number(f.weight_kg));
    // kcal null = no apuntaste nada (no es lo mismo que comer 0); kcal 0 = solo alimentos sin macros
    if (f.kcal != null && f.kcal > 0 && (f.items_without_macros ?? 0) <= reglas.maxSinMacros) g.kcal.push(Number(f.kcal));
  }
  const actual = lunes(hoy);
  const primera = desde(hoy, reglas);
  const out = [];
  for (const [semana, g] of [...porSemana].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (semana < primera || semana >= actual) continue;
    if (g.kcal.length < reglas.minDiasComida || g.peso.length < reglas.minDiasPeso) continue;
    const sig = porSemana.get(sumarDias(semana, 7));
    if (!sig || sumarDias(semana, 7) >= actual || sig.peso.length < reglas.minDiasPeso) continue;
    out.push({
      semana,
      kcalMedia: media(g.kcal),
      pesoMedio: media(g.peso),
      cambioPeso: media(sig.peso) - media(g.peso),
      diasComida: g.kcal.length,
      diasPeso: g.peso.length,
    });
  }
  return out;
}

// Mínimos cuadrados con una feature:  w = Σ(x−x̄)(y−ȳ) / Σ(x−x̄)²,  b = ȳ − w·x̄
export function ajustar(xs, ys) {
  const mx = media(xs);
  const my = media(ys);
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  const w = sxx ? sxy / sxx : 0;
  return { w, b: my - w * mx };
}

// Error medio (MAE) dejando cada semana fuera: se entrena con las demás y se predice esa.
// Así el error se mide en semanas que el modelo no ha visto, como el test del notebook.
function errorFuera(xs, ys) {
  const errs = xs.map((_, i) => {
    const { w, b } = ajustar(xs.filter((_, j) => j !== i), ys.filter((_, j) => j !== i));
    return Math.abs(w * xs[i] + b - ys[i]);
  });
  return media(errs);
}

// Filas de daily_log → modelo, o el motivo por el que todavía no se puede calcular.
//   { estado: "ok", w, b, mantenimiento, semanas, error, kcalMin, kcalMax }
//   { estado: "faltan_datos" | "poca_variedad" | "no_cuadra", semanas, ... }
export function estimar(filas, hoy, reglas = REGLAS) {
  const todas = semanas(filas, hoy, reglas);
  const usadas = todas.slice(-reglas.maxSemanas);
  const n = usadas.length;
  if (n < reglas.minSemanas) return { estado: "faltan_datos", semanas: n, faltan: reglas.minSemanas - n };

  const xs = usadas.map((s) => s.kcalMedia);
  const ys = usadas.map((s) => s.cambioPeso);
  const kcalMin = Math.min(...xs);
  const kcalMax = Math.max(...xs);
  if (kcalMax - kcalMin < reglas.minRangoKcal) return { estado: "poca_variedad", semanas: n, kcalMin, kcalMax };

  const { w, b } = ajustar(xs, ys);
  if (!(w >= reglas.wMin && w <= reglas.wMax)) return { estado: "no_cuadra", semanas: n, w, b, kcalMin, kcalMax };

  return { estado: "ok", w, b, mantenimiento: -b / w, semanas: n, error: errorFuera(xs, ys), kcalMin, kcalMax, desde: usadas[0].semana };
}

// Lo que predice el modelo: cambio de peso semanal comiendo `kcal` al día…
export const cambioCon = (m, kcal) => m.w * kcal + m.b;
// …y las kcal/día para un objetivo de kg/semana:  objetivo = w · kcal + b  →  kcal = (objetivo − b) / w
export const kcalPara = (m, objetivo) => (objetivo - m.b) / m.w;
