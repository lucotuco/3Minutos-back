'use strict';

const { deliveryScore } = require('./eligibility');

/**
 * Orden de las notas DENTRO de un digest: la más interesante arriba, la más floja abajo.
 *
 * Antes salían en el orden de los temas del usuario: si para su primer tema solo había una nota de costado (el juez de
 * tema dijo PARCIAL, por ejemplo "El Eldense de Messi quedó afuera de la Copa del Rey" para el tema Messi), esa nota
 * quedaba primera, arriba de una noticia de verdad. No está mal entregarla si no hay nada mejor del tema, pero no
 * arriba de todo.
 *
 *   1. grupo      notas del tema (SI o sin veredicto) -> notas de costado (PARCIAL) -> sugeridas del rubro (rescate)
 *   2. nivel      buena -> aceptable
 *   3. puntaje    importancia y frescura (el mismo deliveryScore que eligió cada nota), el mayor primero
 *   4. empate     el orden de los temas del usuario
 *
 * Lógica PURA. A una nota guardada antes de estos campos (sin veredicto ni importancia) le falta el dato y no se mueve
 * por él: un digest viejo sin datos queda en el orden en que estaba.
 */

const TIER_RANK = { buena: 0, aceptable: 1 };

function groupOf(item) {
  if (item?.usedFallback || item?.tier === 'sugerida') return 2;
  if (String(item?.topicVerdict || '').toUpperCase() === 'PARCIAL') return 1;
  return 0;
}

function scoreOf(item) {
  const importance = Number(item?.importance);
  const age = Number(item?.ageHoursAtPick);
  if (!Number.isFinite(importance) || !Number.isFinite(age)) return null;
  return deliveryScore(importance, Math.max(0, age));
}

/** Copia de `items` ordenada de la más interesante a la menos (no modifica el array recibido). */
function orderDigestItems(items = []) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item, index) => ({ item, index, group: groupOf(item), tier: TIER_RANK[item?.tier] ?? 9, score: scoreOf(item) }))
    .sort((a, b) => {
      if (a.group !== b.group) return a.group - b.group;
      if (a.tier !== b.tier && a.tier !== 9 && b.tier !== 9) return a.tier - b.tier;
      if (a.score !== null && b.score !== null && a.score !== b.score) return b.score - a.score;
      return a.index - b.index;
    })
    .map((x) => x.item);
}

module.exports = { orderDigestItems };
