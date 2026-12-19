export type EraId =
  | 'hypertext'
  | 'geocities'
  | 'flash'
  | 'portal'
  | 'aero'
  | 'web2'
  | 'grunge'
  | 'skeuo'
  | 'bootstrap'
  | 'flat'
  | 'material'
  | 'neumorph'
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

// Ordered by the year each look arrived. Looks overlapped: Flash sites ran
// beside the portals, grunge beside Web 2.0, and so on.
export const DESIGN_ERAS: DesignEra[] = [
  { id: 'hypertext', from: 1990, to: 1994, name: 'Plain hypertext', summary: 'Grey pages, blue links and whatever the browser drew by default. Documents, not designs.', wikipedia: 'https://en.wikipedia.org/wiki/History_of_the_World_Wide_Web', logo: 'text', pet: { ...CHUNKY, framesPerSecond: 5 } },
  { id: 'geocities', from: 1995, to: 2000, name: 'Homepage era', summary: 'Personal homepages in Times New Roman, with WordArt logos and animated GIFs.', wikipedia: 'https://en.wikipedia.org/wiki/GeoCities', logo: 'image', pet: CHUNKY },
  { id: 'portal', from: 1998, to: 2004, name: 'Table-layout portal', summary: 'Fixed-width boxes, tiny Verdana and bevelled buttons, laid out with tables.', wikipedia: 'https://en.wikipedia.org/wiki/Web_portal', logo: 'image', pet: { ...CHUNKY, framesPerSecond: 12 } },
  { id: 'flash', from: 1999, to: 2005, name: 'Flash sites', summary: 'A small stage in the middle of the screen, a loading bar, tiny pixel type and everything gliding into place.', wikipedia: 'https://en.wikipedia.org/wiki/Adobe_Flash', logo: 'text', pet: { detail: 4, framesPerSecond: 12, shading: 'toon', antialias: true, outline: 2 } },
  { id: 'aero', from: 2004, to: 2012, name: 'Frutiger Aero', summary: 'Blue skies, green hills, bubbles and glassy panels with a shine across the top.', wikipedia: 'https://en.wikipedia.org/wiki/Frutiger_Aero', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'gloss', antialias: true } },
  { id: 'web2', from: 2005, to: 2009, name: 'Web 2.0', summary: 'Glossy buttons, soft gradients, reflections and a Beta badge on everything.', wikipedia: 'https://en.wikipedia.org/wiki/Web_2.0', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'gloss', antialias: true } },
  { id: 'grunge', from: 2006, to: 2010, name: 'Grunge and hand-made', summary: 'Worn paper, masking tape, stamped lettering and handwriting. The scrapbook answer to all the gloss.', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'toon', antialias: true } },
  { id: 'skeuo', from: 2010, to: 2012, name: 'Skeuomorphism', summary: 'Interfaces made to look like real materials: linen, paper, stitching and leather.', wikipedia: 'https://en.wikipedia.org/wiki/Skeuomorph', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'gloss', antialias: true } },
  { id: 'bootstrap', from: 2011, to: 2015, name: 'Bootstrap', summary: 'A dark bar across the top, a big grey welcome box and blue buttons: the framework look half the web shared.', wikipedia: 'https://en.wikipedia.org/wiki/Bootstrap_(front-end_framework)', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'soft', antialias: true } },
  { id: 'flat', from: 2013, to: 2015, name: 'Flat design', summary: 'Depth thrown out. Solid colour, thin type and outlined buttons.', wikipedia: 'https://en.wikipedia.org/wiki/Flat_design', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'flat', antialias: true } },
  { id: 'material', from: 2014, to: 2019, name: 'Material and bold gradients', summary: 'Paper-like cards that cast shadows to show height, over big diagonal gradients.', wikipedia: 'https://en.wikipedia.org/wiki/Material_Design', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'soft', antialias: true } },
  { id: 'neumorph', from: 2019, to: 2021, name: 'Neumorphism', summary: 'One soft colour for everything, with shapes pushed out of the page or pressed into it by light and shadow.', wikipedia: 'https://en.wikipedia.org/wiki/Neumorphism', logo: 'text', pet: { detail: 4, framesPerSecond: 0, shading: 'soft', antialias: true } },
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
