let inFlightCallbackPromise = null;

export function getInFlightCallbackPromise() {
  return inFlightCallbackPromise;
}

export function setInFlightCallbackPromise(promise) {
  inFlightCallbackPromise = promise;
}

export function resetCallbackPromiseForTesting() {
  inFlightCallbackPromise = null;
}
