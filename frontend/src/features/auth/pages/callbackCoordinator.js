const inFlightPromises = new Map();
let activeRecoveryIntent = null;

/**
 * Returns an active in-flight callback promise for a given flow key (e.g. query+hash).
 * If no key is provided, falls back to the first in-flight promise for test compatibility.
 */
export function getInFlightCallbackPromise(key) {
  if (key) {
    return inFlightPromises.get(key) || null;
  }
  return inFlightPromises.values().next().value || null;
}

/**
 * Stores an in-flight callback promise keyed by the flow identifier to prevent duplicate
 * exchanges under React StrictMode / remounts, and auto-deletes the key on settlement
 * so subsequent callbacks in the same application lifetime run fresh.
 */
export function setInFlightCallbackPromise(promise, key = "default") {
  inFlightPromises.set(key, promise);
  promise
    .finally(() => {
      inFlightPromises.delete(key);
    })
    .catch(() => {});
}

export function clearInFlightCallbackPromise(key) {
  if (key) {
    inFlightPromises.delete(key);
  } else {
    inFlightPromises.clear();
  }
}

/**
 * Records SDK-confirmed password recovery intent observed via PASSWORD_RECOVERY auth event.
 */
export function recordRecoveryIntent(session) {
  if (!session) return;
  activeRecoveryIntent = {
    userId: session.user?.id || null,
    token: session.access_token || null,
    timestamp: Date.now(),
  };
}

export function getRecoveryIntent() {
  return activeRecoveryIntent;
}

export function isRecoveryIntentForSession(session) {
  if (!activeRecoveryIntent) return false;
  if (!session) return true;
  if (activeRecoveryIntent.userId && session.user?.id) {
    return activeRecoveryIntent.userId === session.user.id;
  }
  if (activeRecoveryIntent.token && session.access_token) {
    return activeRecoveryIntent.token === session.access_token;
  }
  return true;
}

export function consumeRecoveryIntent() {
  const intent = activeRecoveryIntent;
  activeRecoveryIntent = null;
  return intent;
}

export function resetCallbackPromiseForTesting() {
  inFlightPromises.clear();
  activeRecoveryIntent = null;
}
