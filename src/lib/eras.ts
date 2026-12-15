export type EraId =
  | 'hypertext'
  | 'geocities'
  | 'portal'
  | 'web2'
  | 'skeuo'
  | 'flat'
  | 'material'
  | 'glass'
  | 'neobrutal'

/** How the 3D pig, its truffle and the loading-screen hunt are drawn in an era. */
export interface EraPet {
  /** Rendered pixels per CSS pixel, relative to the chunky original (1 = 90s GIF blocks). */
  detail: number;
  /** Frames per second; 0 draws every display frame. */
  framesPerSecond: number;
  shading: 'gloss' | 'soft' | 'flat' | 'toon';
  antialias: boolean;
  /** Width, in CSS pixels, of a black line drawn around everything. Omit for none. */
  outline?: number;
}

const CHUNKY: EraPet = { detail: 1, framesPerSecond: 10, shading: 'gloss', antialias: false }

export interface DesignEra {
  id: EraId
  /** The years this look was current on the web. Shown in the era gallery. */
  from: number
  to: number
  name: string
  /** One or two plain sentences for the gallery label. */
  summary: string
  /** The closest Wikipedia article about the style, where there is one. */
  wikipedia?: string
  /** The logo is the WordArt image in the early eras and set in type afterwards. */
  logo: 'image' | 'text'
  pet: EraPet
}

// Ordered oldest to newest.
export const DESIGN_ERAS: DesignEra[] = [
  { id: 'hypertext', from: 1990, to: 1994, name: 'Plain hypertext', summary: 'Grey pages, blue links and whatever the browser drew by default. Documents, not designs.', wikipedia: 'https://en.wikipedia.org/wiki/History_of_the_World_Wide_Web', logo: 'text', pet: { ...CHUNKY, framesPerSecond: 5 } },
  { id: 'geocities', from: 1995, to: 2000, name: 'Homepage era', summary: 'Personal homepages in Times New Roman, with WordArt logos and animated GIFs.', wikipedia: 'https://en.wikipedia.org/wiki/GeoCities', logo: 'image', pet: CHUNKY },
  { id: 'portal', from: 2001, to: 2004, name: 'Table-layout portal', summary: 'Fixed-width boxes, tiny Verdana and bevelled buttons, laid out with tables.', wikipedia: 'https://en.wikipedia.org/wiki/Web_portal', logo: 'image', pet: { ...CHUNKY, framesPerSecond: 12 } },
  { id: 'web2', from: 2005, to: 2009, name: 'Web 2.0', summary: 'Glossy buttons, soft gradients, reflections and a Beta badge on everything.', wikipedia: 'https://en.wikipedia.org/wiki/Web_2.0', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'gloss', antialias: true } },
  { id: 'skeuo', from: 2010, to: 2012, name: 'Skeuomorphism', summary: 'Interfaces made to look like real materials: linen, paper, stitching and leather.', wikipedia: 'https://en.wikipedia.org/wiki/Skeuomorph', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'gloss', antialias: true } },
  { id: 'flat', from: 2013, to: 2015, name: 'Flat design', summary: 'Depth thrown out. Solid colour, thin type and outlined buttons.', wikipedia: 'https://en.wikipedia.org/wiki/Flat_design', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'flat', antialias: true } },
  { id: 'material', from: 2016, to: 2019, name: 'Material and bold gradients', summary: 'Paper-like cards that cast shadows to show height, over big diagonal gradients.', wikipedia: 'https://en.wikipedia.org/wiki/Material_Design', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'soft', antialias: true } },
  { id: 'glass', from: 2020, to: 2022, name: 'Glassmorphism', summary: 'Frosted, see-through panels floating over blurred blobs of colour.', wikipedia: 'https://en.wikipedia.org/wiki/Glassmorphism', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'soft', antialias: true } },
  { id: 'neobrutal', from: 2023, to: Infinity, name: 'Neo-brutalism and bento', summary: 'Loud colour, thick black outlines, hard shadows and content packed into tiles.', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'toon', antialias: true, outline: 3 } },
]

/** The look the site was first built with, and the one a new visitor sees. */
export const DEFAULT_ERA_ID: EraId = 'geocities'

export function isEraId(value: unknown): value is EraId {
  return DESIGN_ERAS.some((era) => era.id === value)
}

export function getEraById(id: EraId): DesignEra {
  return DESIGN_ERAS.find((era) => era.id === id) || DESIGN_ERAS[1]
}

/** "2005–2009", or "2023–present" for the era still running. */
export function formatEraYears(era: DesignEra): string {
  return Number.isFinite(era.to) ? `${era.from}–${era.to}` : `${era.from}–present`
}
