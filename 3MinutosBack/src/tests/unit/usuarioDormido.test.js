'use strict';

/**
 * Usuarios dormidos (utils/appActivity.js): si no abren la app hace 14 días no se les arma el digest por adelantado,
 * pero la notificación sale igual. Mongo es falso. Correr:  npm run test:unit
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.env.OPENAI_API_KEY_EMBEDDINGS ||= 'test';
process.env.OPENAI_API_KEY_REVIEW ||= 'test';

const SRC = path.join(__dirname, '..', '..');
const { isDormant, lastAppOpenByUser, DORMANT_AFTER_DAYS } = require('../../utils/appActivity');

const NOW = Date.parse('2026-12-04T11:00:00.000Z'); // 8:00 en Argentina
const diasAtras = (d) => new Date(NOW - d * 24 * 3600e3);

test.before(() => {
  for (const m of ['log', 'warn', 'error']) console[m] = () => {};
});

// ================================================================ la regla
test('dormido: abrió la app hace más de 14 días; despierto: hace menos', () => {
  assert.equal(DORMANT_AFTER_DAYS, 14);
  assert.equal(isDormant({ createdAt: diasAtras(200) }, diasAtras(15), NOW), true);
  assert.equal(isDormant({ createdAt: diasAtras(200) }, diasAtras(13), NOW), false);
});

test('nunca abrió la app: cuenta desde el alta (una cuenta nueva no está dormida)', () => {
  assert.equal(isDormant({ createdAt: diasAtras(3) }, null, NOW), false);
  assert.equal(isDormant({ createdAt: diasAtras(30) }, null, NOW), true);
});

test('sin ningún dato no se lo da por dormido (mejor gastar un digest que dejar a alguien sin)', () => {
  assert.equal(isDormant({}, null, NOW), false);
  assert.equal(isDormant(null, undefined, NOW), false);
});

test('lastAppOpenByUser: última nota vista de cada usuario, y sin usuarios no consulta', async () => {
  let pedidos = 0;
  const Shown = { aggregate: async () => { pedidos++; return [{ _id: 'u1', last: diasAtras(2) }]; } };
  const m = await lastAppOpenByUser(['u1', 'u2'], { Shown });
  assert.deepEqual(m.get('u1'), diasAtras(2));
  assert.equal(m.has('u2'), false);
  assert.equal((await lastAppOpenByUser([], { Shown })).size, 0);
  assert.equal(pedidos, 1);
});

// ================================================================ el job que prepara los digests
function instalarStub(rel, exports) {
  const abs = require.resolve(path.join(SRC, rel));
  require.cache[abs] = { id: abs, filename: abs, loaded: true, exports, children: [], paths: [] };
}

function montarPreparacion({ usuarios, ultimaApertura }) {
  const registro = { armados: [], updates: [], runs: new Map() };
  instalarStub('models/UserPreference.js', { find: () => ({ lean: async () => usuarios }) });
  instalarStub('models/UserShownArticle.js', {
    aggregate: async () => Object.entries(ultimaApertura).map(([id, last]) => ({ _id: id, last })),
  });
  instalarStub('models/UserDeliveryRun.js', {
    findOneAndUpdate: async (filtro) => {
      const _id = `run-${filtro.userId}`;
      registro.runs.set(_id, { _id, status: 'preparing' });
      return { value: { _id }, lastErrorObject: { upserted: _id } };
    },
    updateOne: async (filtro, update) => { registro.updates.push({ filtro, update }); },
    findByIdAndUpdate: async (id, update) => ({ _id: id, status: update.$set.status }),
  });
  instalarStub('utils/buildDigestForUser.js', {
    buildDigestForUser: async (userId) => { registro.armados.push(String(userId)); return { items: [] }; },
  });
  for (const rel of ['utils/appActivity.js', 'utils/prepareUpcomingDeliveryRuns.js']) {
    delete require.cache[require.resolve(path.join(SRC, rel))];
  }
  const { prepareUpcomingDeliveryRuns } = require(path.join(SRC, 'utils', 'prepareUpcomingDeliveryRuns.js'));
  return { prepareUpcomingDeliveryRuns, registro };
}

test('el job no arma el digest de un usuario dormido: deja el run en "deferred"; al activo se lo arma como siempre', async () => {
  const usuarios = [
    { _id: 'activo', name: 'Naty', deliveryTime: '08:05', topics: ['a', 'b', 'c'], createdAt: diasAtras(100) },
    { _id: 'dormido', name: 'Martin', deliveryTime: '08:05', topics: ['a', 'b', 'c'], createdAt: diasAtras(150) },
    { _id: 'nuevo', name: 'Nuevo', deliveryTime: '08:05', topics: ['a', 'b', 'c'], createdAt: diasAtras(1) },
  ];
  const { prepareUpcomingDeliveryRuns, registro } = montarPreparacion({
    usuarios,
    ultimaApertura: { activo: diasAtras(1), dormido: diasAtras(56) },
  });
  const r = await prepareUpcomingDeliveryRuns({ minutesAhead: 15, now: new Date(NOW) });

  assert.deepEqual(registro.armados.sort(), ['activo', 'nuevo']);
  assert.equal(r.find((x) => x.userId === 'dormido').status, 'deferred');
  assert.deepEqual(registro.updates, [{ filtro: { _id: 'run-dormido' }, update: { $set: { status: 'deferred', errorMessage: '' } } }]);
});

// ================================================================ la notificación sale igual
test('la consulta de notificaciones incluye los runs "deferred" (sin digest) además de los preparados', async () => {
  const consultas = [];
  instalarStub('models/UserDeliveryRun.js', {
    find: (filtro) => { consultas.push(filtro); return { sort: () => ({ limit: async () => [] }) }; },
  });
  instalarStub('models/UserPreference.js', {});
  const job = path.join(SRC, 'sendPreparedDigestNotificationsJob.js');
  delete require.cache[require.resolve(job)];
  const { sendPreparedDigestNotifications } = require(job);
  await sendPreparedDigestNotifications({ now: new Date(NOW) });

  assert.deepEqual(consultas[0].$or, [{ status: 'prepared', digest: { $ne: null } }, { status: 'deferred' }]);
  assert.equal(consultas[0].notificationSentAt, null);
});
