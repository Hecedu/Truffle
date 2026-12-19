#!/usr/bin/env python3
"""Draws the Frutiger Aero backdrops: src/Assets/aero-day.svg and aero-night.svg.

    python3 scripts/build_aero_scene.py

The prairie is three overlapping hills, back to front. Each hill is a filled
slope with a noise texture, and on top of that individual grass blades rooted
in the slope: a dense fringe along the crest, so the skyline is grass rather
than a clean curve, and more scattered down the face, growing larger towards
the viewer. Flowers are scattered in drifts. Everything is seeded, so the
output is the same on every run.
"""
import math
import random
from pathlib import Path

W, H = 1600, 1000
OUT = Path(__file__).resolve().parent.parent / 'src' / 'Assets'


# ---------- The lie of the land: the crest of each hill, as y for a given x ----------

def bump(x, centre, width):
    return math.exp(-((x - centre) / width) ** 2)


def far_ridge(x):
    return 716 - 20 * bump(x, 380, 330) - 12 * bump(x, 1000, 260) - 3 * math.sin(x / 61)


def mid_hill(x):
    return 772 - 74 * bump(x, 1290, 400) - 16 * bump(x, 80, 280) - 4 * math.sin(x / 150 + 1)


def main_hill(x):
    # One long sweep: a rounded shoulder left of centre, falling away to the right.
    return 880 - 158 * bump(x, 600, 520) - 26 * bump(x, 1050, 210) + 5 * math.sin(x / 230)


def slope_angle(crest, x):
    return math.atan2(crest(x + 4) - crest(x - 4), 8)


# ---------- Drawing ----------

def n(value):
    text = f'{value:.1f}'
    return text[:-2] if text.endswith('.0') else text


def hill_path(crest):
    points = ' '.join(f'{x} {n(crest(x))}' for x in range(-10, W + 20, 10))
    return f'M-10 {H + 10} L{points} L{W + 10} {H + 10}Z'


def blade(x, y, length, width, lean):
    """One blade: a thin, curved, tapering leaf rooted at (x, y)."""
    tip_x = x + length * math.sin(lean)
    tip_y = y - length * math.cos(lean)
    # The blade bows out before it reaches the tip.
    bow = length * 0.22 * (1 if lean >= 0 else -1)
    mid_x = x + length * 0.5 * math.sin(lean * 0.35) - bow * 0.15
    mid_y = y - length * 0.58
    return (f'M{n(x - width)} {n(y)}Q{n(mid_x - width * 0.5)} {n(mid_y)} {n(tip_x)} {n(tip_y)}'
            f'Q{n(mid_x + width * 0.7)} {n(mid_y)} {n(x + width)} {n(y)}Z')


class Hill:
    def __init__(self, name, crest, in_front=None):
        self.name = name
        self.crest = crest
        self.in_front = in_front  # the crest of the hill that hides this one's foot

    def foot(self, x):
        return min(H + 10, self.in_front(x) + 6) if self.in_front else H + 10

    def grass(self, rng, colours, weights, fringe_step, fringe, scatter, body, wind=0.16):
        """Returns one <path> per colour. fringe and body are (shortest, longest, width)."""
        by_colour = {colour: [] for colour in colours}

        def add(x, y, low, high, width, grow=1.0):
            length = rng.uniform(low, high) * grow
            # Grass grows up towards the light, leaning a little with the slope and the wind.
            lean = -slope_angle(self.crest, x) * 0.45 + wind + rng.gauss(0, 0.26)
            colour = rng.choices(colours, weights)[0]
            by_colour[colour].append((y, blade(x, y, length, width * grow * rng.uniform(0.75, 1.2), lean)))

        # The fringe: blades rooted just under the skyline, standing clear of it.
        x = -10.0
        while x < W + 10:
            add(x, self.crest(x) + rng.uniform(0.5, fringe[1] * 0.25), *fringe)
            x += fringe_step * rng.uniform(0.5, 1.5)

        # The face of the hill: larger and sparser the nearer it comes.
        for _ in range(scatter):
            x = rng.uniform(-10, W + 10)
            top, bottom = self.crest(x), self.foot(x)
            if bottom - top < 4:
                continue
            depth = rng.random() ** 1.4
            y = top + depth * (bottom - top)
            nearness = min(1.0, (y - top) / 190)
            add(x, y, *body, grow=1 + nearness * 1.3)

        paths = []
        for colour in colours:
            blades = sorted(by_colour[colour])  # far ones first
            if blades:
                paths.append(f'<path fill="{colour}" d="{"".join(d for _, d in blades)}"/>')
        return '\n    '.join(paths)

    def spots(self, rng, count, drifts, spread):
        """Places for flowers: gathered into drifts, never on ground that is hidden."""
        centres = [rng.uniform(0, W) for _ in range(drifts)]
        found = []
        tries = 0
        while len(found) < count and tries < count * 30:
            tries += 1
            x = rng.gauss(rng.choice(centres), spread)
            if not -5 < x < W + 5:
                continue
            top, bottom = self.crest(x), self.foot(x)
            if bottom - top < 10:
                continue
            y = top + (0.04 + 0.96 * rng.random() ** 1.3) * (bottom - top)
            found.append((x, y, min(1.0, (y - top) / 190)))
        return sorted(found, key=lambda spot: spot[1])


FLOWER_SYMBOLS = '''
    <symbol id="daisy" viewBox="-10 -10 20 20" overflow="visible">
      <g fill="#fff">
        ''' + ''.join(f'<ellipse rx="1.9" ry="4.6" cy="-5" transform="rotate({a})"/>' for a in range(0, 360, 30)) + '''
      </g>
      <g fill="#e6edf2" opacity=".55">
        ''' + ''.join(f'<ellipse rx=".6" ry="3.4" cy="-5.2" transform="rotate({a})"/>' for a in range(15, 360, 30)) + '''
      </g>
      <circle r="2.9" fill="#ffcf1a"/><circle r="1.7" cx=".5" cy=".6" fill="#f0a100"/>
    </symbol>
    <symbol id="buttercup" viewBox="-10 -10 20 20" overflow="visible">
      <g fill="#ffe02e">
        ''' + ''.join(f'<ellipse rx="3.4" ry="4" cy="-3.6" transform="rotate({a})"/>' for a in range(0, 360, 72)) + '''
      </g>
      <circle r="2.1" fill="#f4b400"/><circle r="5.5" fill="#fff8a0" opacity=".25"/>
    </symbol>
    <symbol id="cornflower" viewBox="-10 -10 20 20" overflow="visible">
      <g fill="#5d78f0">
        ''' + ''.join(f'<path d="M0 0L-1.6 -6.4L0 -5.2L1.6 -6.4Z" transform="rotate({a})"/>' for a in range(0, 360, 36)) + '''
      </g>
      <circle r="2" fill="#7b55d9"/><circle r="1" fill="#2c2470"/>
    </symbol>
    <symbol id="poppy" viewBox="-10 -10 20 20" overflow="visible">
      <g fill="#ea3324">
        ''' + ''.join(f'<ellipse rx="4.4" ry="4.8" cy="-3.2" transform="rotate({a})"/>' for a in (0, 95, 180, 268)) + '''
      </g>
      <ellipse rx="3" ry="2.4" cy="-3.4" fill="#ff6a50" opacity=".5"/>
      <circle r="1.9" fill="#2a1710"/><circle r=".8" fill="#6b8a2a"/>
    </symbol>'''

KINDS = ['daisy', 'buttercup', 'cornflower', 'poppy']


def dots(rng, spots, size):
    """Flowers too far off to have a shape: specks of colour."""
    by_colour = {'#ffffff': [], '#ffe02e': [], '#b9a8ff': []}
    for x, y, nearness in spots:
        r = size * (0.7 + nearness) * rng.uniform(0.7, 1.3)
        colour = rng.choices(list(by_colour), [5, 4, 1])[0]
        by_colour[colour].append(f'M{n(x - r)} {n(y)}a{n(r)} {n(r * 0.7)} 0 1 0 {n(2 * r)} 0a{n(r)} {n(r * 0.7)} 0 1 0 {n(-2 * r)} 0')
    return '\n    '.join(f'<path fill="{colour}" d="{"".join(marks)}"/>' for colour, marks in by_colour.items() if marks)


def flowers(rng, spots, small, large, stem_colour, weights, tilt):
    """Flowers with a stem. tilt squashes them: a meadow is seen at a low angle."""
    out = []
    for x, y, nearness in spots:
        size = small + (large - small) * nearness * rng.uniform(0.7, 1.15)
        height = size * rng.uniform(1.1, 1.9)
        sway = rng.gauss(0.12, 0.2) * height
        head_x, head_y = x + sway, y - height
        kind = rng.choices(KINDS, weights)[0]
        out.append(
            f'<path d="M{n(x)} {n(y)}Q{n(x + sway * 0.2)} {n(y - height * 0.6)} {n(head_x)} {n(head_y)}" '
            f'fill="none" stroke="{stem_colour}" stroke-width="{n(max(0.5, size * 0.09))}"/>'
            f'<use href="#{kind}" x="-10" y="-10" width="20" height="20" '
            f'transform="translate({n(head_x)} {n(head_y)}) rotate({n(rng.uniform(-14, 14))}) '
            f'scale({n(size / 20)} {n(size / 20 * tilt * rng.uniform(0.85, 1.1))})"/>'
        )
    return '\n    '.join(out)


# ---------- The two skies ----------

DAY_SKY_DEFS = '''
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0a55b8"/>
      <stop offset=".3" stop-color="#2583df"/>
      <stop offset=".52" stop-color="#6db8f2"/>
      <stop offset=".67" stop-color="#b5defa"/>
      <stop offset=".74" stop-color="#e3f3fc"/>
    </linearGradient>
    <radialGradient id="sun" cx=".8" cy=".04" r=".7">
      <stop offset="0" stop-color="#fff" stop-opacity=".85"/>
      <stop offset=".12" stop-color="#fff" stop-opacity=".45"/>
      <stop offset=".45" stop-color="#fff" stop-opacity=".1"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <!-- Cumulus: thresholded noise, lit from above with a grey underside. -->
    <filter id="clouds" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".0028 .0075" numOctaves="6" seed="23" result="n"/>
      <feColorMatrix in="n" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  3.4 0 0 0 -1.78" result="shape"/>
      <feGaussianBlur in="shape" stdDeviation="2.5" result="soft"/>
      <feOffset in="soft" dy="-14" result="up"/>
      <feComposite in="soft" in2="up" operator="out" result="under"/>
      <feColorMatrix in="under" values="0 0 0 0 .52  0 0 0 0 .62  0 0 0 0 .76  0 0 0 .55 0" result="shade"/>
      <feGaussianBlur in="shade" stdDeviation="9" result="shadeSoft"/>
      <feComposite in="shadeSoft" in2="soft" operator="in" result="shadeIn"/>
      <feMerge><feMergeNode in="soft"/><feMergeNode in="shadeIn"/></feMerge>
    </filter>
    <linearGradient id="cloudFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".25"/>
      <stop offset=".3" stop-color="#fff" stop-opacity="1"/>
      <stop offset=".6" stop-color="#fff" stop-opacity=".9"/>
      <stop offset=".73" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <mask id="cloudMask"><rect width="1600" height="1000" fill="url(#cloudFade)"/></mask>'''

DAY_SKY = '''
  <rect width="1600" height="1000" fill="url(#sky)"/>
  <g mask="url(#cloudMask)"><rect width="1600" height="1000" filter="url(#clouds)"/></g>
  <rect width="1600" height="1000" fill="url(#sun)"/>'''

NIGHT_SKY_DEFS = '''
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#01060f"/>
      <stop offset=".4" stop-color="#041a30"/>
      <stop offset=".66" stop-color="#083a4c"/>
      <stop offset=".76" stop-color="#0f5a5c"/>
    </linearGradient>
    <filter id="stars" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="2" seed="8"/>
      <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  10 0 0 0 -7.15"/>
    </filter>
    <linearGradient id="starFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff"/>
      <stop offset=".7" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <mask id="starMask"><rect width="1600" height="1000" fill="url(#starFade)"/></mask>
    <!-- Aurora: noise pulled into vertical rays, shown only along a ribbon. -->
    <filter id="rays" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".014 .0009" numOctaves="3" seed="31"/>
      <feColorMatrix values="0 0 0 0 .25  0 0 0 0 1  0 0 0 0 .62  2.6 0 0 0 -.75"/>
      <feGaussianBlur stdDeviation="3 9"/>
    </filter>
    <filter id="rays2" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".011 .0009" numOctaves="3" seed="64"/>
      <feColorMatrix values="0 0 0 0 .3  0 0 0 0 .7  0 0 0 0 1  2.6 0 0 0 -.8"/>
      <feGaussianBlur stdDeviation="3 9"/>
    </filter>
    <filter id="ribbonBlur" filterUnits="userSpaceOnUse" x="-300" y="-300" width="2200" height="1600"><feGaussianBlur stdDeviation="26 46"/></filter>
    <mask id="ribbon1" maskContentUnits="userSpaceOnUse">
      <path d="M-50 430 C 250 250 520 470 820 330 S 1350 220 1700 380" fill="none" stroke="#fff" stroke-width="170" filter="url(#ribbonBlur)"/>
    </mask>
    <mask id="ribbon2" maskContentUnits="userSpaceOnUse">
      <path d="M300 560 C 620 470 900 600 1200 500 S 1500 470 1700 540" fill="none" stroke="#fff" stroke-width="120" filter="url(#ribbonBlur)"/>
    </mask>
    <linearGradient id="glow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3fe0a0" stop-opacity="0"/>
      <stop offset=".5" stop-color="#3fe0a0" stop-opacity=".28"/>
    </linearGradient>'''

NIGHT_SKY = '''
  <rect width="1600" height="1000" fill="url(#sky)"/>
  <g mask="url(#starMask)"><rect width="1600" height="1000" filter="url(#stars)"/></g>
  <g mask="url(#ribbon1)"><rect width="1600" height="1000" filter="url(#rays)"/></g>
  <g mask="url(#ribbon2)" opacity=".8"><rect width="1600" height="1000" filter="url(#rays2)"/></g>
  <rect y="520" width="1600" height="480" fill="url(#glow)"/>'''

# Colours for each hill: (slope, top to bottom), (blades, dark to light), blade weights.
DAY = {
    'far': (['#b3d88c', '#8cc06a'], ['#86b862', '#a6cf80', '#c6e3a2'], [3, 4, 2]),
    'mid': (['#a6d552', '#6cb22c', '#4d9a1e'], ['#4c981c', '#6db42a', '#93cd3e', '#c0e666'], [3, 5, 4, 1.5]),
    'main': (['#b9e040', '#79bf26', '#3f9014'], ['#2c7a0d', '#479a15', '#6bb921', '#9bd638', '#cfee70'], [3, 5, 6, 4, 1.2]),
    'haze': '#e6f4fc', 'rim': '#f0fab0', 'stem': '#3d8a12', 'shade': '#123f04',
    'texture_dark': '.07 .26 .02', 'texture_light': '.92 1 .45', 'flower_opacity': 1,
}
NIGHT = {
    'far': (['#1a5a48', '#0f3a2c'], ['#12443a', '#1c6450', '#2b8468'], [4, 3, 1]),
    'mid': (['#195534', '#0d3520', '#082414'], ['#0a2a18', '#124228', '#1c6038', '#2f8a58'], [4, 5, 3, 0.8]),
    'main': (['#1f6238', '#0f3a1e', '#061708'], ['#06190a', '#0c2c14', '#144522', '#1f6636', '#3a9a64'], [4, 5, 5, 2.5, 0.7]),
    'haze': '#1f8f86', 'rim': '#7dffc4', 'stem': '#103a1c', 'shade': '#000',
    'texture_dark': '0 .05 .02', 'texture_light': '.35 .95 .6', 'flower_opacity': 0.5,
}


def build(night):
    rng = random.Random(2004)
    c = NIGHT if night else DAY
    far = Hill('far', far_ridge, mid_hill)
    mid = Hill('mid', mid_hill, main_hill)
    main = Hill('main', main_hill)
    # The far ridge is also hidden by the main hill wherever that stands taller.
    far.in_front = lambda x: min(mid_hill(x), main_hill(x))

    def gradient(name, stops, x2=0.35):
        marks = ''.join(f'<stop offset="{n(i / (len(stops) - 1))}" stop-color="{colour}"/>' for i, colour in enumerate(stops))
        return f'<linearGradient id="{name}" x1=".15" y1="0" x2="{x2}" y2="1">{marks}</linearGradient>'

    def texture(name, frequency, seed, rgb, alpha):
        return (f'<filter id="{name}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">'
                f'<feTurbulence type="fractalNoise" baseFrequency="{frequency}" numOctaves="4" seed="{seed}"/>'
                f'<feColorMatrix values="0 0 0 0 {rgb.split()[0]}  0 0 0 0 {rgb.split()[1]}  0 0 0 0 {rgb.split()[2]}  {alpha}"/></filter>')

    hills = [far, mid, main]
    defs = [NIGHT_SKY_DEFS if night else DAY_SKY_DEFS]
    for hill in hills:
        defs.append(gradient(f'{hill.name}Fill', c[hill.name][0]))
        defs.append(f'<path id="{hill.name}Shape" d="{hill_path(hill.crest)}"/>')
        defs.append(f'<clipPath id="{hill.name}Clip"><use href="#{hill.name}Shape"/></clipPath>')
    # Blade-shaped noise under the drawn blades, finer the further away it is.
    defs.append(texture('farDark', '.95 .1', 9, c['texture_dark'], '2.6 0 0 0 -1.1'))
    defs.append(texture('midDark', '.7 .055', 12, c['texture_dark'], '2.8 0 0 0 -1.2'))
    defs.append(texture('mainDark', '.46 .03', 5, c['texture_dark'], '3 0 0 0 -1.3'))
    defs.append(texture('mainLight', '.52 .036', 41, c['texture_light'], '2.8 0 0 0 -1.34'))
    defs.append('''<filter id="patches" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".0022 .008" numOctaves="3" seed="77"/>
      <feColorMatrix values="0 0 0 0 ''' + c['texture_dark'].replace(' ', '  0 0 0 0 ') + '''  3.2 0 0 0 -1.45"/>
      <feGaussianBlur stdDeviation="14"/>
    </filter>
    <filter id="blur3"><feGaussianBlur stdDeviation="3"/></filter>
    <filter id="blur12" x="-.1" y="-.5" width="1.2" height="2"><feGaussianBlur stdDeviation="12"/></filter>
    <linearGradient id="haze" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="''' + c['haze'] + '''" stop-opacity="0"/>
      <stop offset=".5" stop-color="''' + c['haze'] + '''" stop-opacity=".55"/>
      <stop offset="1" stop-color="''' + c['haze'] + '''" stop-opacity="0"/>
    </linearGradient>''')
    defs.append(FLOWER_SYMBOLS)

    def slope(hill, textures, rim):
        # Each hill darkens the ground just behind its crest, then sits on top.
        layers = [
            f'<use href="#{hill.name}Shape" fill="{c["shade"]}" filter="url(#blur12)" transform="translate(0 -7)" opacity=".3"/>',
            f'<use href="#{hill.name}Shape" fill="url(#{hill.name}Fill)"/>',
            f'<g clip-path="url(#{hill.name}Clip)">',
        ]
        for name, opacity in textures:
            layers.append(f'  <rect y="640" width="1600" height="360" filter="url(#{name})" opacity="{opacity}"/>')
        layers.append(f'  <use href="#{hill.name}Shape" fill="none" stroke="{c["rim"]}" stroke-width="{rim}" filter="url(#blur3)" opacity="{0.4 if night else 0.65}"/>')
        layers.append('</g>')
        return '\n  '.join(layers)

    opacity = c['flower_opacity']
    body = [NIGHT_SKY if night else DAY_SKY]

    body.append('<!-- The far ridge, paled by the air in front of it. -->')
    body.append(slope(far, [('farDark', 0.3), ('patches', 0.4)], 2))
    body.append(f'<g>\n    {far.grass(rng, c["far"][1], c["far"][2], 3.2, (2.5, 5, 0.6), 0, (0, 0, 0))}\n  </g>')
    body.append('<rect y="640" width="1600" height="150" fill="url(#haze)"/>')

    body.append('<!-- The middle hill. -->')
    body.append(slope(mid, [('midDark', 0.4), ('patches', 0.5)], 3))
    body.append(f'<g>\n    {mid.grass(rng, c["mid"][1], c["mid"][2], 2.6, (5, 9, 0.9), 700, (4, 8, 0.8))}\n  </g>')
    body.append(f'<g opacity="{opacity}">\n    {dots(rng, mid.spots(rng, 260, 7, 90), 0.9)}\n  </g>')

    body.append('<!-- The main hill. -->')
    body.append(slope(main, [('patches', 0.65), ('mainDark', 0.5), ('mainLight', 0.3)], 5))
    main_grass = main.grass(rng, c['main'][1], c['main'][2], 2.1, (9, 17, 1.2), 1900, (7, 13, 1.1))
    body.append(f'<g>\n    {main_grass}\n  </g>')
    body.append(f'<g opacity="{opacity}">\n    {dots(rng, main.spots(rng, 150, 6, 110), 1.3)}\n    '
                f'{flowers(rng, main.spots(rng, 190, 8, 95), 5, 17, c["stem"], [6, 5, 2, 1.2], 0.7)}\n  </g>')
    # A second, thinner pass of grass, so some flowers stand behind blades.
    body.append(f'<g>\n    {main.grass(rng, c["main"][1][1:], c["main"][2][1:], 9, (9, 15, 1.1), 420, (8, 14, 1.1))}\n  </g>')

    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMax slice">\n'
            '  <!-- Generated by scripts/build_aero_scene.py. Edit that, not this. -->\n'
            '  <defs>' + '\n    '.join(defs) + '\n  </defs>\n  ' + '\n  '.join(body) + '\n</svg>\n')


if __name__ == '__main__':
    for name, night in (('aero-day.svg', False), ('aero-night.svg', True)):
        svg = build(night)
        (OUT / name).write_text(svg)
        print(f'{name}: {len(svg) / 1024:.0f} KB')
