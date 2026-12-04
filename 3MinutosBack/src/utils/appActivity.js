'use strict';

/**
 * Usuarios "dormidos": no abren la app hace DORMANT_AFTER_DAYS días. A ellos no se les arma el digest por adelantado
 * (gastaba OpenAI y ancho de banda todos los días en resúmenes que nadie leía: en noviembre 2026, 19 de 22 usuarios
 * activos no abrían la app hace semanas). La notificación se les sigue mandando, y si abren la app el digest se arma
 * en ese momento (GET /users/:id/digest).
 *
 * "Abrir la app" = que la app haya marcado notas como vistas (user_shown_articles). Un usuario que nunca abrió cuenta
 * desde que se registró, así que una cuenta nueva no está dormida.
 */

const UserShownArticle = require('../models/UserShownArticle');

const DORMANT_AFTER_DAYS = Number(process.env.DORMANT_AFTER_DAYS || 14);
const DAY_MS = 24 * 3600e3;

/** Lógica pura: ¿el usuario está dormido? Sin ningún dato (ni vistas ni fecha de alta) no se lo da por dormido. */
function isDormant(user, lastOpenAt, now = Date.now(), days = DORMANT_AFTER_DAYS) {
  const reference = lastOpenAt || user?.createdAt;
  const t = reference ? new Date(reference).getTime() : NaN;
  if (!Number.isFinite(t)) return false;
  return now - t > days * DAY_MS;
}

/** userId (string) -> fecha de la última vez que abrió la app (la última nota marcada como vista). */
async function lastAppOpenByUser(userIds = [], { Shown = UserShownArticle } = {}) {
  if (!userIds.length) return new Map();
  const rows = await Shown.aggregate([
    { $match: { userId: { $in: userIds } } },
    { $group: { _id: '$userId', last: { $max: '$shownAt' } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.last]));
}

module.exports = { DORMANT_AFTER_DAYS, isDormant, lastAppOpenByUser };
