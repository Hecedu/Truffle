// How the 3D props are rendered. The page sets this to suit the design era on
// show. It lives apart from the three.js code so the page can set it without
// loading three.js.

export type PetShading =
  | 'gloss'   // Phong with a hard white highlight: 90s CG
  | 'soft'    // matte, gently lit: clay
  | 'flat'    // unlit palette colours: no depth at all
  | 'toon';   // two-tone cel shading

/** A solid line drawn around everything in a scene, as part of the 3D render
 *  itself (not a CSS filter, which some browsers skip on WebGL canvases). */
export interface PetOutline {
  /** Line width in CSS pixels. */
  width: number;
  color: string;
  /** A second line around the first, for pages the first would vanish into. */
  halo?: { width: number, color: string };
}

export interface PetStyle {
  shading: PetShading;
  /** Smooth edges. Off for the chunky, GIF-like looks. */
  antialias: boolean;
  outline: PetOutline | null;
}

/** The look every pet scene is built with. Scenes read it once, when they start,
 *  so a scene has to be remounted to pick up a change. */
export const petStyle: PetStyle = { shading: 'gloss', antialias: false, outline: null };

export function setPetStyle(style: PetStyle) {
  petStyle.shading = style.shading;
  petStyle.antialias = style.antialias;
  petStyle.outline = style.outline;
}

/** Multiplies a scene's rendered size by `detail` and divides its pixel scale by
 *  the same, so it keeps its on-screen size but is drawn that many times finer. */
export function withDetail<T extends { renderWidth: number, renderHeight: number, pixelScale: number, detail: number }>(settings: T): T {
  return {
    ...settings,
    renderWidth: Math.round(settings.renderWidth * settings.detail),
    renderHeight: Math.round(settings.renderHeight * settings.detail),
    pixelScale: settings.pixelScale / settings.detail,
  };
}
