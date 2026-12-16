import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actividadesDelDia, basal, diaSemana, duracionMin, gastoDelDia, gastoSemana, kcalActividad,
  lunesDe, objetivoAjustado, solapes, validar,
} from "../public/rutina.js";

// Su semana tipo: L y X gimnasio 18-20 + rugby 20-21:30; sábado partido.
const bloques = [
  { id: "g1", weekday: 1, start_time: "18:00", end_time: "20:00", kind: "gym", intensity: "media" },
  { id: "r1", weekday: 1, start_time: "20:00", end_time: "21:30", kind: "rugby", intensity: "intensa" },
  { id: "g3", weekday: 3, start_time: "18:00", end_time: "20:00", kind: "gym", intensity: "media" },
  { id: "r3", weekday: 3, start_time: "20:00", end_time: "21:30", kind: "rugby", intensity: "intensa" },
  { id: "p6", weekday: 6, start_time: "16:00", end_time: "17:30", kind: "partido", intensity: "media" },
];
const perfil = { sex: "m", birth_year: 2000, height_cm: 180, activity_factor: 1.35 };
const ctx = { perfil, pesoKg: 85, bloques, eventos: [] };

test("diaSemana y lunesDe (2026-12-14 es lunes)", () => {
  assert.equal(diaSemana("2026-12-14"), 1);
  assert.equal(diaSemana("2026-12-20"), 7);
  assert.equal(lunesDe("2026-12-20"), "2026-12-14");
});

test("duración, también cruzando medianoche", () => {
  assert.equal(duracionMin({ start_time: "20:00", end_time: "21:30" }), 90);
  assert.equal(duracionMin({ start_time: "23:30:00", end_time: "00:30:00" }), 60);
});

test("basal de Mifflin-St Jeor", () => {
  // 10·85 + 6,25·180 − 5·26 + 5 = 1850
  assert.equal(basal(perfil, 85, 2026), 1850);
  assert.equal(basal({ ...perfil, height_cm: null }, 85), null);
});

test("kcal netas: rugby intenso 1,5 h a 85 kg = (8,3−1)·85·1,5", () => {
  assert.equal(kcalActividad(bloques[1], 85), Math.round(7.3 * 85 * 1.5));
});

test("un evento cancela un bloque solo ese día y otro se añade", () => {
  const eventos = [
    { day: "2026-12-14", skip_block_id: "r1" },
    { day: "2026-12-14", start_time: "07:00", end_time: "07:40", kind: "carrera", intensity: "suave" },
  ];
  const lunes = actividadesDelDia("2026-12-14", bloques, eventos);
  assert.deepEqual(lunes.map((a) => a.kind), ["carrera", "gym"]);
  assert.equal(actividadesDelDia("2026-12-21", bloques, eventos).length, 2);
});

test("gasto del día = basal × factor + deporte", () => {
  const g = gastoDelDia("2026-12-14", ctx);
  assert.equal(g.base, Math.round(1850 * 1.35));
  assert.equal(g.deporte, kcalActividad(bloques[0], 85) + kcalActividad(bloques[1], 85));
  assert.equal(g.total, g.base + g.deporte);
  assert.equal(gastoDelDia("2026-12-15", ctx).deporte, 0);
});

test("sin perfil hay deporte pero no total", () => {
  const g = gastoDelDia("2026-12-14", { ...ctx, perfil: null });
  assert.ok(g.deporte > 0);
  assert.equal(g.total, null);
});

test("objetivo ajustado: la semana suma lo mismo que 7 × tu objetivo", () => {
  const goals = { k: 3500, p: 175, c: 480, f: 95 };
  const semana = gastoSemana("2026-12-16", ctx).map((d) => objetivoAjustado(goals, d.day, ctx));
  const total = semana.reduce((s, d) => s + d.k, 0);
  assert.ok(Math.abs(total - 7 * 3500) <= 7 * 4, `total=${total}`); // redondeo a gramos de hidratos
  assert.ok(semana[0].k > 3500, "lunes (gym + rugby) sube");
  assert.ok(semana[1].k < 3500, "martes (descanso) baja");
  assert.equal(semana[0].p, 175);
  assert.equal(semana[0].k - 3500, (semana[0].c - 480) * 4, "la diferencia va a hidratos");
});

test("validar y solapes", () => {
  assert.equal(validar(bloques[0]), null);
  assert.match(validar({ ...bloques[0], end_time: "18:00" }), /distinta/);
  assert.match(validar({ ...bloques[0], kind: "x" }), /actividad/);
  assert.deepEqual(solapes([...bloques, { id: "x", weekday: 1, start_time: "19:00", end_time: "19:30" }]), [["g1", "x"]]);
});
