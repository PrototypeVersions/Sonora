// Background-safe timers.
//
// Chrome slows setInterval to once a second (or less) in hidden tabs. A world
// that runs for an hour with the screen dimmed would then miss clock pulses.
// Timers inside a dedicated Web Worker are not throttled that way, so Sonora
// drives its scheduler and conductor from one. A screen wake lock is also
// requested while a world runs so the Mac doesn't sleep.

export function createTicker(intervalMs, fn) {
  let worker = null;
  let fallback = null;
  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
      const src = `let id=null;onmessage=(e)=>{if(e.data.cmd==='start'){clearInterval(id);id=setInterval(()=>postMessage(0),e.data.ms);}else{clearInterval(id);id=null;}};`;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      worker = new Worker(url);
      worker.onmessage = () => fn();
    }
  } catch {
    worker = null;
  }
  return {
    start() {
      if (worker) worker.postMessage({ cmd: 'start', ms: intervalMs });
      else fallback = setInterval(fn, intervalMs);
    },
    stop() {
      if (worker) worker.postMessage({ cmd: 'stop' });
      if (fallback) clearInterval(fallback);
      fallback = null;
    },
  };
}

let wakeLock = null;

export async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    /* not supported or denied - not fatal */
  }
}
