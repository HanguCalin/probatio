---
name: Probatio
description: Errare humanum est. An "are you human?" check signed like a European airport.
colors:
  sign: "#ffcc00"
  graphite: "#2a2d31"
  graphite-hover: "#3b3f45"
  floor: "#e6e6e1"
  panel: "#ffffff"
  rule: "#a9aaa6"
  muted: "#4a4d52"
  clear: "#17804a"
  stop: "#b3261e"
typography:
  display:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 800
    lineHeight: 1.05
  display-lg:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "48px"
    fontWeight: 800
    lineHeight: 1.05
  numeral:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    fontFeature: "tnum"
  numeral-lg:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "36px"
    fontWeight: 800
    fontFeature: "tnum"
  headline:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: 1.25
  title:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "21px"
    fontWeight: 800
  row:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
  body:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.625
  body-compact:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.375
  small:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.375
  label:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    fontFeature: "tnum"
rounded:
  tile-sm: "6px"
  tile-lg: "8px"
  button: "10px"
spacing:
  xs: "12px"
  sm: "16px"
  md: "20px"
  lg: "24px"
  xl: "36px"
components:
  button-primary:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.panel}"
    typography: "{typography.title}"
    rounded: "{rounded.button}"
    padding: "12px 24px"
    minHeight: "64px"
    width: "100%"
  button-primary-hover:
    backgroundColor: "{colors.graphite-hover}"
  button-secondary:
    backgroundColor: "{colors.floor}"
    textColor: "{colors.graphite}"
    typography: "{typography.row}"
    rounded: "{rounded.button}"
    padding: "10px 24px"
    minHeight: "56px"
    width: "100%"
  button-secondary-hover:
    backgroundColor: "{colors.panel}"
  sign-band:
    backgroundColor: "{colors.sign}"
    textColor: "{colors.graphite}"
    typography: "{typography.display}"
    padding: "24px 20px"
  sign-band-terminus:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.sign}"
  number-tile:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.sign}"
    rounded: "{rounded.tile-sm}"
    size: "48px"
  pictogram-tile:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.sign}"
    rounded: "{rounded.tile-lg}"
    size: "64px"
  gate-tile:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.panel}"
    rounded: "{rounded.tile-sm}"
    size: "36px"
  gate-tile-current:
    backgroundColor: "{colors.sign}"
    textColor: "{colors.graphite}"
  gate-tile-cleared:
    backgroundColor: "{colors.clear}"
    textColor: "{colors.panel}"
  gate-tile-skipped:
    backgroundColor: "{colors.floor}"
    textColor: "{colors.muted}"
  info-panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.graphite}"
    typography: "{typography.small}"
    padding: "12px 16px"
---

# Design System: Probatio

## Overview

**Creative North Star: "Gate Signage"**

Probatio is signed like a European airport terminal. The visitor always knows which gate they are at and which comes next. Flat signal-yellow sign fields own whole bands of the screen, graphite carries panels, text and the primary action, and the ground is a pale terminal-floor grey. White appears only as information panels. Green and red are lane lights: they mean cleared and blocked, and nothing else.

The density is that of a departures hall: heavy, short sign copy at the top, a hairline-ruled list of gates beneath, framed information panels, and one big action at thumb height. Everything is flat. Depth comes from colour blocks and 2px graphite rules, never from shadow, gradient, glass or glow. One face, Atkinson Hyperlegible Next, does all the work, with weight (400 / 600 / 800) doing the job other systems give to a second family.

The signature move is that the sign advances gate to gate: on each step the yellow band slides in from the right (28px, 320ms, expo-out) and a cleared gate's number tile turns into a green lane light with a check. Only `/play` is built. `/stage` (projector) and `/bank` (fictional bank demo) are stubs; the extension rules for them in this file are marked as such and are not yet evidenced by code.

**Key Characteristics:**
- Region-scale colour: yellow and graphite fill whole bands, not accents.
- Number tiles and single-stroke pictogram tiles as the wayfinding vocabulary.
- A head rule that names the span and the next stop ("Gate 1 of 3 · next: Follow the shape"; phone plans have 2 tests, laptop plans 3, and the server shuffles their order).
- 2px graphite rules and 1px grey hairlines instead of cards and shadows.
- Lane-light green and red reserved for state.
- One hyperlegible face, three weights, tabular numerals for every count.

## Colors

A signage palette: one loud field colour, one dark ink, a quiet ground, and two state lights.

### Primary
- **Signal Yellow** (sign): the sign band behind the current gate, the current gate's tile in the list, the numeral in number tiles, the arrow inside the primary button, the text selection colour, the browser theme colour and the focus ring for controls sitting on a graphite ground. Always paired with graphite, never with white text.
- **Terminal Graphite** (graphite): text, sign panels, number and pictogram tiles, the primary button, the head rule and the 2px structural rules, the terminus sign band (graphite with yellow text), and the default focus ring (including around a graphite button on the floor or a panel). **Graphite Lift** (graphite-hover) is its hover state only.

### Tertiary
- **Lane Green** (clear): a cleared gate tile and a granted permission, with white pictogram on top.
- **Lane Red** (stop): a blocked permission only, with white pictogram on top.

### Neutral
- **Terminal Floor** (floor): the page ground, the pinned action bar and the scrollbar track.
- **Panel White** (panel): information panels (privacy, access results, notes) and the hover fill of the secondary button. Also the text colour on graphite and lane-light fills.
- **Hairline Grey** (rule): 1px separators between gate rows and the outline of a skipped gate tile. Non-text only.
- **Departure Board Grey** (muted): secondary text on floor and panel (durations, statuses, helper lines), 6.9:1 on floor.

### Named Rules
**The Lane Light Rule.** Green and red appear only to report a state (cleared, granted, blocked). Never as decoration, branding, emphasis or chart colour.

**The Whole Band Rule.** Signal yellow is used at region scale (a full-width band, a full tile) or as a small mark on graphite. It is not a thin accent line, a tint, or a text colour on light grounds.

**The Trap Exemption Rule.** Agent-trap copy (deliberately very-low-contrast pixels and visually hidden DOM, `aria-hidden`) is exempt from every contrast and accessibility rule here. Never raise its contrast, unhide it, or "fix" it in an audit.

## Typography

**Display Font:** Atkinson Hyperlegible Next (with system-ui, sans-serif)
**Body Font:** Atkinson Hyperlegible Next
**Label Font:** Atkinson Hyperlegible Next with tabular numerals

**Character:** A face designed for low-vision legibility, used like a signage alphabet: extra-bold for signs and actions, semibold for list rows and labels, regular for explanation.

### Hierarchy
- **Display** (800, 32px, 48px from 1024px up, 1.05): the gate name in the sign band; the number tile numeral beside it sits at 26px / 36px.
- **Headline** (800, 28px, tight): page-level messages outside the sign band, such as the error state.
- **Title** (800, 21px): primary button labels.
- **Row** (600, 18px): gate names in the gate list; secondary button labels.
- **Body** (400, 17px, 1.625): explanations, capped at 40ch.
- **Small** (400, 15px, 1.375): panel copy, durations, helper lines under the action.
- **Label** (600, 14px, tabular): the head rule's status line. The wordmark in the head rule is 17px at 800.

### Named Rules
**The Tabular Count Rule.** Every gate number, duration and "x of y" count uses tabular numerals, so numbers hold their column as they change.

**The Slashed Zero Rule.** Atkinson Hyperlegible Next slashes its zero by design, to keep 0 and O apart, and has no plain-zero alternate (its only features are ccmp, frac, locl, pnum and tnum), so running text keeps the slashed zero. Never add a second face for digits.

**The Sign Copy Rule.** Sign-band text is a short name ("Camera & motion", "Follow the shape"), never a sentence. Sentences live in body text below the band.

## Layout

A single centred column: 576px max on phones and tablets, 768px from 1024px up, with 20px side padding. Vertical order is fixed: head rule, sign band (full-bleed colour, content in the column), body line, gate list, panels, then the action area.

On phones the action area is pinned to the bottom (sticky, floor background, 2px graphite top rule, safe-area padding) so the primary action sits at thumb height. From 1024px up it unpins and flows after the content with 24px above.

Rhythm runs on 12 / 16 / 20 / 24px steps: 12px inside rows and between stacked buttons, 20px between body blocks, 24px above the gate list and inside the sign band (36px from 1024px up). The sign band grid is pictogram tile, title (with number tile), arrow.

**The Next Stop Rule.** The head rule always names where the visitor is and what comes next ("Gate n of N · next: …"); a surface that has a sequence shows its span and next stop there.

## Elevation & Depth

Flat, no shadows anywhere. Depth is colour blocking (yellow or graphite bands over the floor), white panels framed by a 2px graphite border, and rules: 2px graphite for structure (head rule, top of the gate list, pinned action bar) and 1px hairline grey between rows. The only motion-based depth cue is the primary button nudging down 1px on press.

### Named Rules
**The Flat Sign Rule.** No box-shadow, gradient, blur, glass or glow. If something needs to stand out, give it a band of colour or a 2px graphite frame.

## Shapes

Small, firm radii that read as enamel sign tiles: 6px for number and gate tiles, 8px for the pictogram tile, 10px for buttons. Panels and bands are square-cornered. Pictograms are drawn single-stroke on a 24px grid, 2.25 stroke, round caps and joins, inheriting the current colour; they sit inside square tiles. Tiles are always square (36, 48, 64px; 80px for the pictogram tile from 1024px up).

## Components

### Buttons
Heavy and unmistakable, like a gate door.
- **Shape:** 10px corners, full width.
- **Primary:** graphite fill, white 21px extra-bold label left, yellow arrow pictogram right, at least 64px tall (grows for a two-line label), 24px side padding. Hover lifts to Graphite Lift over 150ms; press nudges 1px down; busy state dims to 70% with a wait cursor and `aria-busy`.
- **Focus:** 3px ring offset 3px. The offset puts the ring on the ground behind the control, so it takes that ground's colour rule: graphite on the floor or a panel (also around a graphite button), yellow only for controls sitting on a graphite ground (band, panel).
- **Motion:** hover and focus colour changes on buttons and links fade over 150ms; under reduced motion they are instant.
- **Secondary:** floor fill with a 2px graphite border, 18px semibold label, at least 56px tall; hover fills white. Used only under a primary, as the "continue without" path.

### Sign Band (signature)
Full-width yellow band with a graphite pictogram tile (yellow pictogram), a graphite number tile (yellow numeral) and the gate name in display type, closed by an arrow. When the sequence ends it inverts to a graphite band with yellow type, a yellow tile with a check, and no arrow. It re-keys on each step and plays the advance animation (slide 28px from the right, 0.6 to 1 opacity, 320ms, cubic-bezier(0.16, 1, 0.3, 1)); reduced motion turns the animation off. The band is a polite live region so each new gate is announced.

### Gate List
An ordered list under a 2px graphite top rule, rows separated by 1px hairlines: 36px gate tile, 18px semibold name, 15px muted status (duration, "Now", "Cleared", "Skipped"). Gate tile states: upcoming (graphite with white numeral), current (yellow with 2px graphite border), cleared (lane green with white check), skipped (hairline outline with muted dash). Every state has a screen-reader label.

### Information Panel
White fill, 2px graphite border, square corners, 12px by 16px padding, 15 to 16px copy; optionally led by a pictogram (lock for privacy) or a status tile (access results: green check, red cross, or outlined dash).

### Head Rule
A 2px graphite bottom rule; the 17px extra-bold wordmark left and the 14px semibold tabular status right.

### Extension rules (not built yet)
These carry the world to `/stage` and `/bank`; they are rules, not observed components.
- **Stage (projector):** keep the floor ground, the head rule naming span and next stop, and region-scale yellow and graphite. Lay out radars, leaderboard and attack matrix as dense hairline-ruled sections (2px graphite between regions, 1px hairline within). Leaderboard rows are fixed furniture: number tile, name, score in tabular numerals, same columns every row. Lane green and red may mark pass/fail cells in the attack matrix, since those are states. Scale type up for distance rather than adding new faces.
- **Bank:** the fictional bank is a scene inside the world, so it uses the same tokens; it must not borrow any real bank's name, logo or colours.

## Do's and Don'ts

### Do:
- **Do** give the current step a full-width Signal Yellow band with a graphite number tile.
- **Do** frame information in white panels with a 2px graphite border, square corners.
- **Do** draw new icons as single-stroke pictograms on the 24px grid at 2.25 stroke, round caps, inside square tiles.
- **Do** use tabular numerals for every count, duration and score.
- **Do** keep the primary action graphite, full width, at least 64px tall, with the yellow arrow. Keep labels short enough for one line at 390px.
- **Do** honour reduced motion by dropping the sign-advance animation.
- **Do** leave agent-trap copy exactly as low-contrast or hidden as it was built.

### Don't:
- **Don't** use shadows, gradients, glass, blur or glow.
- **Don't** use lane green or red for anything but a state.
- **Don't** put white text on Signal Yellow or yellow text on the floor.
- **Don't** add a second typeface; vary weight instead.
- **Don't** wrap content in rounded, shadowed cards; use bands, rules and bordered panels.
- **Don't** use icon fonts, emoji or text glyphs as icons.
