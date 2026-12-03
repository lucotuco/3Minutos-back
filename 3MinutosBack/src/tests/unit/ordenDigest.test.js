'use strict';

/**
 * Orden de las notas dentro de un digest (utils/digestOrder.js): la más interesante arriba, la más floja abajo.
 * Caso real (Naty F, 3/12/2026): para el tema Messi solo había una nota de costado ("El Eldense de Messi quedó afuera
 * de la Copa del Rey", juez: PARCIAL) y salía primera, arriba de River y de Milei.
 * Correr:  npm run test:unit
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { orderDigestItems } = require('../../utils/digestOrder');

const nota = (topic, extra = {}) => ({ topic, tier: 'buena', topicVerdict: 'SI', importance: 60, ageHoursAtPick: 6, ...extra });
const temas = (items) => items.map((i) => i.topic);

test('el caso de Naty: la nota de costado (PARCIAL) baja al final aunque su tema sea el primero', () => {
  const items = [
    nota('Messi', { topicVerdict: 'PARCIAL', importance: 50, ageHoursAtPick: 15.8 }),
    nota('River Plate', { importance: 65, ageHoursAtPick: 13.9 }),
    nota('Milei', { importance: 70, ageHoursAtPick: 3.4 }),
  ];
  assert.deepEqual(temas(orderDigestItems(items)), ['Milei', 'River Plate', 'Messi']);
});

test('entre notas del tema manda el puntaje (importancia y frescura): la más fuerte arriba', () => {
  const items = [
    nota('A', { importance: 55, ageHoursAtPick: 20 }),
    nota('B', { importance: 80, ageHoursAtPick: 2 }),
    nota('C', { importance: 65, ageHoursAtPick: 8 }),
  ];
  assert.deepEqual(temas(orderDigestItems(items)), ['B', 'C', 'A']);
});

test('una "buena" va antes que una "aceptable", y la sugerida del rubro (rescate) siempre al final', () => {
  const items = [
    nota('Rescate', { tier: 'sugerida', usedFallback: true, topicVerdict: null, importance: 90, ageHoursAtPick: 1 }),
    nota('Aceptable', { tier: 'aceptable', importance: 45, ageHoursAtPick: 1 }),
    nota('Parcial', { topicVerdict: 'PARCIAL', importance: 90, ageHoursAtPick: 1 }),
    nota('Buena', { importance: 55, ageHoursAtPick: 20 }),
  ];
  assert.deepEqual(temas(orderDigestItems(items)), ['Buena', 'Aceptable', 'Parcial', 'Rescate']);
});

test('sin veredicto del juez (temas oficiales) cuenta como nota del tema, no como de costado', () => {
  const items = [nota('Parcial', { topicVerdict: 'PARCIAL', importance: 90 }), nota('Oficial', { topicVerdict: null, importance: 50 })];
  assert.deepEqual(temas(orderDigestItems(items)), ['Oficial', 'Parcial']);
});

test('un digest viejo sin esos datos queda en el orden en que estaba, y empates respetan el orden de los temas', () => {
  const viejos = [{ topic: 'A' }, { topic: 'B' }, { topic: 'C' }];
  assert.deepEqual(temas(orderDigestItems(viejos)), ['A', 'B', 'C']);
  const iguales = [nota('A'), nota('B'), nota('C')];
  assert.deepEqual(temas(orderDigestItems(iguales)), ['A', 'B', 'C']);
});

test('no modifica el array que recibe y tolera entradas raras', () => {
  const items = [nota('A', { topicVerdict: 'PARCIAL' }), nota('B')];
  const copia = [...items];
  orderDigestItems(items);
  assert.deepEqual(items, copia);
  assert.deepEqual(orderDigestItems(null), []);
  assert.deepEqual(orderDigestItems([]), []);
});
