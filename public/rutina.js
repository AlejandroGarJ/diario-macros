// Rutina semanal y gasto energético. Módulo sin dependencias: lo usa el navegador
// (pestaña Semana y objetivo del día en Diario) y lo prueban los tests.
//
// Gasto del día = metabolismo basal (Mifflin-St Jeor) × factor de actividad SIN deporte
//               + kcal netas del deporte: (MET − 1) × kg × horas.
// Se resta 1 MET porque el reposo ya está contado en el basal.
// METs aproximados del Compendium of Physical Activities (Herrmann et al., 2024).

export const ACTIVIDADES = {
  gym: { nombre: "Gimnasio (fuerza)", icono: "🏋", met: { suave: 3.5, media: 5, intensa: 6 } },
  rugby: { nombre: "Rugby (entreno)", icono: "🏉", met: { suave: 5, media: 6.3, intensa: 8.3 } },
  partido: { nombre: "Partido", icono: "🏆", met: { suave: 7, media: 8.3, intensa: 9.5 } },
  carrera: { nombre: "Carrera", icono: "🏃", met: { suave: 6, media: 8.3, intensa: 10.5 } },
  cardio: { nombre: "Cardio / acondicionamiento", icono: "🚴", met: { suave: 4.5, media: 6.5, intensa: 8.5 } },
  movilidad: { nombre: "Movilidad / recuperación", icono: "🧘", met: { suave: 2.3, media: 2.5, intensa: 3 } },
  otro: { nombre: "Otro", icono: "⏱", met: { suave: 3, media: 5, intensa: 7 } },
};
export const INTENSIDADES = ["suave", "media", "intensa"];

// Factor de actividad del día sin contar el deporte (trabajo, pasos...).
export const FACTORES_BASE = [
  { v: 1.2, nombre: "Sentado casi todo el día" },
  { v: 1.35, nombre: "Oficina + algo de paseo" },
  { v: 1.5, nombre: "De pie / caminas bastante" },
  { v: 1.7, nombre: "Trabajo físico" },
];

export const DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

const DIA = 86400000;
const fecha = (iso) => new Date(iso + "T00:00:00Z");
const isoDe = (d) => d.toISOString().slice(0, 10);
export const sumarDias = (iso, n) => isoDe(new Date(fecha(iso).getTime() + n * DIA));
/** 1 = lunes ... 7 = domingo */
export const diaSemana = (iso) => ((fecha(iso).getUTCDay() + 6) % 7) + 1;
export const lunesDe = (iso) => sumarDias(iso, 1 - diaSemana(iso));

/** "18:30" → minutos desde medianoche. */
export const aMin = (hhmm) => {
  const [h, m] = String(hhmm).slice(0, 5).split(":").map(Number);
  return h * 60 + (m || 0);
};
/** Duración en minutos; si la hora de fin es menor, cruza la medianoche. */
export const duracionMin = (b) => {
  const d = aMin(b.end_time) - aMin(b.start_time);
  return d > 0 ? d : d + 1440;
};

/** Metabolismo basal (Mifflin-St Jeor, 1990). Null si falta algún dato. */
export function basal({ sex, birth_year, height_cm }, pesoKg, anio = new Date().getUTCFullYear()) {
  if (!sex || !birth_year || !height_cm || !pesoKg) return null;
  const edad = anio - birth_year;
  return Math.round(10 * pesoKg + 6.25 * height_cm - 5 * edad + (sex === "m" ? 5 : -161));
}

export function metDe(a) {
  const act = ACTIVIDADES[a.kind] || ACTIVIDADES.otro;
  return act.met[a.intensity] ?? act.met.media;
}

/** kcal netas de una actividad (lo que gasta por encima del reposo). */
export const kcalActividad = (a, pesoKg) => Math.round((metDe(a) - 1) * pesoKg * (duracionMin(a) / 60));

/**
 * Actividades de un día: los bloques de la rutina de ese día de la semana,
 * menos los que tengan un evento que los cancela ese día, más los eventos sueltos.
 * Cada resultado lleva origin: "rutina" | "evento".
 */
export function actividadesDelDia(iso, bloques, eventos) {
  const ds = diaSemana(iso);
  const delDia = eventos.filter((e) => e.day === iso);
  const cancelados = new Set(delDia.filter((e) => e.skip_block_id).map((e) => e.skip_block_id));
  const rutina = bloques
    .filter((b) => b.weekday === ds && b.active !== false && !cancelados.has(b.id))
    .map((b) => ({ ...b, origin: "rutina" }));
  const sueltos = delDia.filter((e) => !e.skip_block_id).map((e) => ({ ...e, origin: "evento" }));
  return [...rutina, ...sueltos].sort((a, b) => aMin(a.start_time) - aMin(b.start_time));
}

/** Gasto estimado de un día: { basal, base, deporte, total, actividades }. */
export function gastoDelDia(iso, { perfil, pesoKg, bloques = [], eventos = [] }) {
  const acts = actividadesDelDia(iso, bloques, eventos).map((a) => ({ ...a, kcal: pesoKg ? kcalActividad(a, pesoKg) : null }));
  const deporte = acts.reduce((s, a) => s + (a.kcal || 0), 0);
  const bmr = perfil ? basal(perfil, pesoKg, Number(iso.slice(0, 4))) : null;
  const base = bmr == null ? null : Math.round(bmr * (perfil.activity_factor || 1.35));
  return { basal: bmr, base, deporte, total: base == null ? null : base + deporte, actividades: acts };
}

/** Gasto de los 7 días de la semana (lunes a domingo) que contiene `iso`. */
export function gastoSemana(iso, ctx) {
  const lunes = lunesDe(iso);
  return Array.from({ length: 7 }, (_, i) => {
    const d = sumarDias(lunes, i);
    return { day: d, ...gastoDelDia(d, ctx) };
  });
}

/**
 * Objetivo del día ajustado a la rutina. Tu objetivo diario es la MEDIA de la semana:
 * los días con más deporte suben y los de descanso bajan, y la semana suma lo mismo.
 * La diferencia va a los hidratos (4 kcal/g), que es lo que pide el entreno.
 */
export function objetivoAjustado(goals, iso, ctx) {
  const semana = gastoSemana(iso, ctx);
  const media = semana.reduce((s, d) => s + d.deporte, 0) / 7;
  const hoy = semana.find((d) => d.day === iso).deporte;
  const delta = Math.round(hoy - media);
  const c = Math.max(0, Math.round(goals.c + delta / 4));
  return { k: goals.k + (c - goals.c) * 4, p: goals.p, c, f: goals.f, delta: (c - goals.c) * 4 };
}

/** Comprueba un bloque o evento antes de guardarlo; devuelve el error o null. */
export function validar(a) {
  if (!ACTIVIDADES[a.kind]) return "Elige una actividad";
  if (!INTENSIDADES.includes(a.intensity)) return "Elige la intensidad";
  if (!/^\d{2}:\d{2}/.test(a.start_time || "") || !/^\d{2}:\d{2}/.test(a.end_time || "")) return "Pon la hora de inicio y de fin";
  if (aMin(a.start_time) === aMin(a.end_time)) return "La hora de fin tiene que ser distinta a la de inicio";
  if (duracionMin(a) > 360) return "Más de 6 horas seguidas: revisa las horas";
  return null;
}

/** Bloques que se solapan en el mismo día de la semana (para avisar, no para bloquear). */
export function solapes(bloques) {
  const out = [];
  for (let i = 0; i < bloques.length; i++)
    for (let j = i + 1; j < bloques.length; j++) {
      const a = bloques[i], b = bloques[j];
      if (a.weekday !== b.weekday) continue;
      if (aMin(a.start_time) < aMin(b.end_time) && aMin(b.start_time) < aMin(a.end_time)) out.push([a.id, b.id]);
    }
  return out;
}
