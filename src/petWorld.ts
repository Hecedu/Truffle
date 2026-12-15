// The little world the pig and the truffle share. They are separate
// components, so they talk through this module: the truffle says what is
// happening to it, and the pig says when it has taken its bite.

export type PetEvent =
  | 'truffle-grabbed'   // the user picked the truffle up
  | 'truffle-landed'    // it was dropped and came to rest on the pig's platform
  | 'truffle-falling'   // it was dropped where there is no platform under it
  | 'truffle-lost'      // it fell out of view (or sat uneaten for too long)
  | 'truffle-eaten';    // the pig bit it

type Listener = (event: PetEvent) => void;

const listeners = new Set<Listener>();

export const petWorld = {
  /** Horizontal centre of the truffle, in viewport (client) pixels. */
  truffleX: 0,
  /** The element the pig walks along; its bottom edge is the ground. */
  platform: null as HTMLElement | null,
  /** How far above the platform's bottom edge the ground line sits, in CSS pixels. */
  groundInset: 2,

  emit(event: PetEvent) {
    listeners.forEach((listener) => listener(event));
  },

  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
