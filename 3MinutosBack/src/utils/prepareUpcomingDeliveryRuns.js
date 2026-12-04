const UserPreference = require('../models/UserPreference');
const UserDeliveryRun = require('../models/UserDeliveryRun');
const { buildDigestForUser } = require('./buildDigestForUser');
const { isDormant, lastAppOpenByUser } = require('./appActivity');

const {
  getLocalDateString,
  parseTimeToMinutes,
  getMinutesNow,
} = require('../utils/dateHelpers');

function isMinutesInWindow(deliveryMinutes, nowMinutes, minutesAhead) {
  if (deliveryMinutes === null) return false;

  const endMinutes = (nowMinutes + minutesAhead) % 1440;

  if (nowMinutes <= endMinutes) {
    return deliveryMinutes >= nowMinutes && deliveryMinutes <= endMinutes;
  }

  return deliveryMinutes >= nowMinutes || deliveryMinutes <= endMinutes;
}

async function prepareUpcomingDeliveryRuns({
  minutesAhead = 15,
  now = new Date(),
} = {}) {
  const users = await UserPreference.find({
    isActive: true,
  }).lean();

  const nowMinutes = getMinutesNow(now);
  const deliveryDate = getLocalDateString(now);

  const usersInWindow = users.filter((user) => {
    const deliveryMinutes = parseTimeToMinutes(user.deliveryTime);
    return isMinutesInWindow(deliveryMinutes, nowMinutes, minutesAhead);
  });

  const results = [];

  // Quién no abre la app hace semanas: a esos no se les arma el digest ahora (ver appActivity.js).
  let lastOpen = new Map();
  try {
    lastOpen = await lastAppOpenByUser(usersInWindow.map((u) => u._id));
  } catch (error) {
    console.error('No se pudo leer la última apertura de la app; se arma el digest a todos:', error.message);
  }

  for (const user of usersInWindow) {
    let run;
    let deliveryRun;

    try {
      run = await UserDeliveryRun.findOneAndUpdate(
        {
          userId: user._id,
          deliveryDate,
          deliveryTime: user.deliveryTime,
        },
        {
          $setOnInsert: {
            userId: user._id,
            deliveryDate,
            deliveryTime: user.deliveryTime,
            status: 'preparing',
            preferencesSnapshot: {
              topics: user.topics || [],
              deliveryTime: user.deliveryTime,
            },
          },
        },
        {
          upsert: true,
          returnDocument: 'after',
          includeResultMetadata: true,
          setDefaultsOnInsert: true,
        }
      );

      deliveryRun = run?.value;

      if (!deliveryRun) {
        throw new Error(
          `findOneAndUpdate no devolvió deliveryRun. run=${JSON.stringify(run)}`
        );
      }

      const wasCreated = Boolean(run.lastErrorObject?.upserted);

      if (!wasCreated) {
        results.push({
          userId: String(user._id),
          name: user.name,
          deliveryTime: user.deliveryTime,
          created: false,
          status: deliveryRun.status,
          runId: String(deliveryRun._id),
        });

        continue;
      }

      if (isDormant(user, lastOpen.get(String(user._id)), now.getTime())) {
        // Sin digest: la notificación sale igual (sendPreparedDigestNotificationsJob) y el digest se arma cuando
        // abra la app (GET /users/:id/digest).
        await UserDeliveryRun.updateOne({ _id: deliveryRun._id }, { $set: { status: 'deferred', errorMessage: '' } });
        results.push({
          userId: String(user._id),
          name: user.name,
          deliveryTime: user.deliveryTime,
          created: true,
          status: 'deferred',
          runId: String(deliveryRun._id),
        });
        continue;
      }

      const digest = await buildDigestForUser(user._id, { background: true });

      const updatedRun = await UserDeliveryRun.findByIdAndUpdate(
        deliveryRun._id,
        {
          $set: {
            status: 'prepared',
            digest,
            preparedAt: new Date(),
            errorMessage: '',
          },
        },
        {
          returnDocument: 'after',
        }
      );

      if (!updatedRun) {
        throw new Error(
          `No se pudo actualizar UserDeliveryRun con id=${String(deliveryRun._id)}`
        );
      }

      results.push({
        userId: String(user._id),
        name: user.name,
        deliveryTime: user.deliveryTime,
        created: true,
        status: updatedRun.status,
        runId: String(updatedRun._id),
      });
    } catch (error) {
      const errorMessage = error.message || 'Unknown prepare error';

      if (deliveryRun?._id) {
        const erroredRun = await UserDeliveryRun.findByIdAndUpdate(
          deliveryRun._id,
          {
            $set: {
              status: 'error',
              errorMessage,
            },
          },
          {
            returnDocument: 'after',
          }
        );

        results.push({
          userId: String(user._id),
          name: user.name,
          deliveryTime: user.deliveryTime,
          created: false,
          status: erroredRun?.status || 'error',
          runId: erroredRun?._id ? String(erroredRun._id) : String(deliveryRun._id),
          errorMessage: erroredRun?.errorMessage || errorMessage,
        });

        continue;
      }

      results.push({
        userId: String(user._id),
        name: user.name,
        deliveryTime: user.deliveryTime,
        created: false,
        status: 'error',
        errorMessage,
      });
    }
  }

  return results;
}

module.exports = {
  prepareUpcomingDeliveryRuns,
};