import { test } from "node:test";
import assert from "node:assert/strict";
import { REGLAS, W_TEORICA, ajustar, cambioCon, desde, estimar, kcalPara, lunes, semanas, sumarDias } from "../public/modelo.js";

// Datos inventados como los de ml/generar_datos_ejemplo.py: el peso en ayunas de cada día
// refleja lo que comiste hasta el día anterior, más ruido de agua/báscula.
function simular({ inicio = "2026-01-05", semanasObjetivo, mantenimiento = 2650, ruido = 0.3, semilla = 7 }) {
  let s = semilla;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
  const normal = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  let peso = 80;
  const filas = [];
  semanasObjetivo.forEach((objetivo, i) => {
    for (let d = 0; d < 7; d++) {
      const day = sumarDias(inicio, i * 7 + d);
      const kcal = Math.round(objetivo + 200 * normal());
      filas.push({ day, weight_kg: Math.round((peso + ruido * normal()) * 10) / 10, kcal, items_without_macros: 0 });
      peso += (kcal - mantenimiento) / 7700;
    }
  });
  return filas;
}
const OBJETIVOS = [2650, 2600, 2200, 2150, 2250, 2700, 2950, 3050, 2900, 2300, 2100, 2500, 2400, 2800];
const hoyTras = (filas) => sumarDias(filas.at(-1).day, 2);

test("lunes, sumarDias y desde: semanas de lunes a domingo", () => {
  assert.equal(lunes("2026-12-14"), "2026-12-14"); // lunes
  assert.equal(lunes("2026-12-16"), "2026-12-14"); // miércoles
  assert.equal(lunes("2026-12-20"), "2026-12-14"); // domingo
  assert.equal(sumarDias("2026-12-28", 7), "2027-01-04");
  assert.equal(desde("2026-12-16"), sumarDias("2026-12-14", -7 * REGLAS.ventanaSemanas));
});

test("ajustar: recupera la recta exacta (mínimos cuadrados)", () => {
  const xs = [2000, 2400, 2800, 3200];
  const { w, b } = ajustar(xs, xs.map((x) => 0.0009 * x - 2.4));
  assert.ok(Math.abs(w - 0.0009) < 1e-12);
  assert.ok(Math.abs(b + 2.4) < 1e-9);
});

test("semanas: solo semanas terminadas, con datos suficientes y la siguiente también", () => {
  const filas = simular({ semanasObjetivo: [2500, 2500, 2500] }); // 05/01, 12/01 y 19/01
  // Hoy es miércoles de la 3.ª semana: la 3.ª está a medias, así que solo cuenta la 1.ª (su siguiente, la 2.ª, ya terminó).
  const s = semanas(filas, "2026-01-21");
  assert.deepEqual(s.map((x) => x.semana), ["2026-01-05"]);
  const sem1 = filas.slice(0, 7).map((f) => f.weight_kg);
  const sem2 = filas.slice(7, 14).map((f) => f.weight_kg);
  const media = (a) => a.reduce((t, x) => t + x, 0) / a.length;
  assert.ok(Math.abs(s[0].cambioPeso - (media(sem2) - media(sem1))) < 1e-9);
});

test("semanas: no cuentan días sin apuntar, con kcal 0 ni con muchos alimentos sin macros", () => {
  const filas = simular({ semanasObjetivo: [2500, 2500, 2500] });
  const hoy = hoyTras(filas);
  assert.equal(semanas(filas, hoy)[0].diasComida, 7);
  filas[0].kcal = null; // no apuntó nada
  filas[1].kcal = 0; // solo alimentos sin macros
  filas[2].items_without_macros = REGLAS.maxSinMacros + 1;
  assert.equal(semanas(filas, hoy)[0].diasComida, 4);
  filas[3].kcal = null; // 3 días válidos < minDiasComida → la semana ya no vale
  assert.notEqual(semanas(filas, hoy)[0].semana, "2026-01-05");
});

test("semanas: hace falta pesarse en la semana siguiente", () => {
  const filas = simular({ semanasObjetivo: [2500, 2500, 2500] });
  for (const f of filas.slice(7, 14).slice(0, 5)) f.weight_kg = null; // 2.ª semana: solo 2 pesajes
  const s = semanas(filas, hoyTras(filas));
  assert.ok(!s.some((x) => x.semana === "2026-01-05"), "la 1.ª no tiene con qué compararse");
  assert.ok(!s.some((x) => x.semana === "2026-01-12"), "la 2.ª tiene pocos pesajes");
});

test("estimar: con suficientes semanas variadas encuentra el mantenimiento", () => {
  const filas = simular({ semanasObjetivo: OBJETIVOS });
  const m = estimar(filas, hoyTras(filas));
  assert.equal(m.estado, "ok");
  assert.equal(m.semanas, REGLAS.maxSemanas); // 13 válidas, se queda con las 12 más recientes
  assert.ok(Math.abs(m.mantenimiento - 2650) < 150, `mantenimiento ${m.mantenimiento}`);
  assert.ok(m.w > W_TEORICA * 0.6 && m.w < W_TEORICA * 1.4, `w ${m.w}`);
  assert.ok(m.error > 0 && m.error < 0.5, `error ${m.error}`);
  assert.ok(Math.abs(cambioCon(m, m.mantenimiento)) < 1e-9);
  assert.ok(Math.abs(cambioCon(m, kcalPara(m, -0.5)) + 0.5) < 1e-9);
});

test("estimar: faltan datos con pocas semanas", () => {
  const filas = simular({ semanasObjetivo: OBJETIVOS.slice(0, 4) });
  assert.deepEqual(estimar(filas, hoyTras(filas)), { estado: "faltan_datos", semanas: 3, faltan: REGLAS.minSemanas - 3 });
});

test("estimar: poca variedad si todas las semanas comes casi lo mismo", () => {
  const filas = simular({ semanasObjetivo: Array(10).fill(2500) });
  assert.equal(estimar(filas, hoyTras(filas)).estado, "poca_variedad");
});

test("estimar: no cuadra si el peso baja al comer más", () => {
  const filas = simular({ semanasObjetivo: OBJETIVOS.slice(0, 10) });
  const kcalMedia = (i) => filas.slice(i * 7, i * 7 + 7).reduce((t, f) => t + f.kcal, 0) / 7;
  // Pesos inventados al revés: cuanto más comes esa semana, más bajas la siguiente.
  let peso = 80;
  for (let i = 0; i < 10; i++) {
    for (const f of filas.slice(i * 7, i * 7 + 7)) f.weight_kg = peso;
    peso -= (kcalMedia(i) - 2650) / 1000;
  }
  const m = estimar(filas, hoyTras(filas));
  assert.equal(m.estado, "no_cuadra");
  assert.ok(m.w < 0);
});
