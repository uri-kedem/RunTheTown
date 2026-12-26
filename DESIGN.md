---
name: RunTheTown
description: High-contrast outdoor athletic utility. One orange signal on quiet surfaces, numbers a runner reads at arm's length, in bright sun and before dawn.
colors:
  canvas: "#FAF9F6"
  surface: "#FFFFFF"
  well: "#F1F0EC"
  ink: "#111315"
  ink-2: "#41464D"
  ink-3: "#646A73"
  line: "#E2E4E8"
  line-strong: "#7C828B"
  signal: "#FF5500"
  on-signal: "#FFFFFF"
  signal-ink: "#B84300"
  panel: "#111315"
  on-panel: "#F5F6F8"
  on-panel-2: "#A9AFB8"
  danger: "#B3261E"
  success: "#15753C"
  warning: "#8A5A00"
  route-1: "#0B5FFF"
  route-2: "#B5179E"
  route-3: "#007A6C"
  route-done: "#7C828B"
  route-casing: "#111315"
  canvas-dark: "#0F1114"
  surface-dark: "#181B20"
  well-dark: "#23272E"
  ink-dark: "#F5F6F8"
  ink-2-dark: "#C7CBD2"
  ink-3-dark: "#9BA2AD"
  line-dark: "rgba(255, 255, 255, 0.10)"
  line-strong-dark: "rgba(255, 255, 255, 0.36)"
  signal-ink-dark: "#FF8A5C"
  panel-dark: "#0A0C0E"
  danger-dark: "#FF8A80"
  success-dark: "#5BD28C"
  warning-dark: "#F2B84B"
  route-1-dark: "#5C9DFF"
  route-2-dark: "#F472D0"
  route-3-dark: "#33D1BE"
  route-done-dark: "#70757D"
  route-casing-dark: "#0A0C0E"
typography:
  telemetry-hero:
    fontFamily: "'Barlow Condensed', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "88px"
    fontWeight: 700
    lineHeight: 0.92
    letterSpacing: "-0.03em"
    fontFeature: "'tnum' 1"
  telemetry-large:
    fontFamily: "'Barlow Condensed', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "72px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "'tnum' 1"
  telemetry-medium:
    fontFamily: "'Barlow Condensed', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "44px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.02em"
    fontFeature: "'tnum' 1"
  telemetry:
    fontFamily: "'Barlow Condensed', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "32px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.01em"
    fontFeature: "'tnum' 1"
  telemetry-small:
    fontFamily: "'Barlow Condensed', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.01em"
    fontFeature: "'tnum' 1"
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  action:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  control:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "0em"
  caption:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.06em"
  mono:
    fontFamily: "'SF Mono', ui-monospace, Menlo, monospace"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  s: "8px"
  m: "12px"
  l: "18px"
  full: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
components:
  button-primary:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.on-signal}"
    typography: "{typography.action}"
    rounded: "{rounded.full}"
    height: "56px"
    padding: "0 16px"
  button-primary-disabled:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink-3}"
  button-secondary:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.m}"
    height: "48px"
    padding: "0 12px"
  button-run:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.m}"
    height: "56px"
  button-danger-armed:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-signal}"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.full}"
    height: "44px"
    padding: "0 16px"
  chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
  segmented:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.m}"
    height: "52px"
  segmented-selected:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.s}"
  wheel:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    typography: "{typography.telemetry-small}"
    rounded: "{rounded.m}"
    height: "220px"
  input:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.m}"
    height: "48px"
    padding: "0 12px"
  sheet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.l}"
    padding: "0 16px 16px"
  list-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    height: "56px"
    padding: "12px 0"
  route-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.l}"
    padding: "12px"
  finish-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.display}"
    rounded: "{rounded.l}"
    padding: "24px"
  turn-banner:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.on-panel}"
    rounded: "{rounded.l}"
    padding: "12px 16px"
  turn-banner-alert:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-signal}"
  telemetry-hero:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.telemetry-hero}"
  telemetry-strip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.telemetry}"
  meta-label:
    textColor: "{colors.ink-3}"
    typography: "{typography.label}"
---

<!-- STATUS (Nov 30, 2026). Approved by Uri that day ("All eight") and built:
the colours of both themes, the one orange and where it may appear, the phone's own typeface
(no typeface is fetched), the number face with even digits on every number, the text sizes of
the scale, the pill for the primary action, the three corners, the two shadows, rows on
hairlines, the dark turn banner, the route colours by day and on the night map, the cover
without glow, blur or letter shadow, dialogs as sheets at the foot of a phone, the runner's dot
kept in the part of the map the panels leave free (upright, sideways and on a wide screen), and
logical properties so the whole of it mirrors in Hebrew.
Simplified the same day with his word ("All seven"): the route's sheet no longer repeats the
card, the run panel is shorter (its note is read at the start and put away; the report is
offered while paused), the planner and the finish card say each thing once.
Built on Dec 1, 2026 ("Do the finish card, the two-tap delete and the spacing scale"): every
padding, margin and gap of the stylesheet is on the spacing steps (a test keeps them there),
the finish card names the route and its town under its heading, and "Delete run" on it takes
two taps.
Built on Dec 14, 2026 (Uri, with a picture of the wheel he wanted, and ten decisions settled
with him): the distance and the time are chosen on a wheel, not typed (see "Wheel"). The pace of
a run by time got the same wheel the same day ("I want to add the same wheel for pace selection").
Built on Dec 15, 2026, after the design review of the wheel and Uri's yes to its pictures: the
whole width of the wheel turns it, a run by time says what is missing on its button and lifts
the pace into view. The named paces (Easy, Steady, Brisk, Fast, My usual pace) were removed the
same day ("delete the ready pace rubics, it's irrelevant"): the pace is chosen on its wheel alone.
The companion of this file is `.impeccable/design.json` (the components as live snippets). -->

# Design System: RunTheTown

## Overview

**Creative North Star: "The Trail Blaze"**

A trail blaze is one stroke of high-visibility paint on a quiet surface, and a walker who sees
it knows where to go. RunTheTown works the same way. Surfaces are calm and nearly colourless:
warm white in bright sun, low-glare asphalt before dawn. One orange marks two things only, the
route under the runner's feet and the single action a screen exists for. The numbers of a run
are the loudest thing in the app, set in a condensed italic face that reads at arm's length.

The system is a **high-contrast outdoor athletic utility**, modelled on the clarity, the bold
telemetry and the calm restraint of the reference pictures Uri supplied on Nov 27, 2026 (Nike
Run Club and Runkeeper, in `docs/ui-references/`): black on white, one signal colour that
appears once per screen, heavy italic numerals, pill-shaped actions under the thumb, lists
divided by hairlines. It is built for one hand on an iPhone, outdoors, with the map as the main
thing on the screen. It covers every screen of the app, the cover page's styling included
(Uri, Nov 30, 2026: "nothing is off limits, every part of the app's design is included"); the
assets and words listed under Do's and Don'ts stay as they are.

It rejects the stock look the Nov 30 critique found between the app's big moments: a popular
toolkit's default grey-blue scale, a web typeface fetched from a server, one soft shadow under
everything, a bordered card around every row, and tinted capital-letter badges.

**Key Characteristics:**
- One signal colour, used for the route being run and one primary action per screen.
- Ink on warm white by day, off-white on asphalt by night; every text pair at WCAG AA or better.
- Numbers first: one hero number, then a strip of three, all with equal-width digits.
- The map fills the screen; controls sit in the lower thumb zone.
- Hairlines and space divide things; a box is drawn only around something that floats or is chosen.
- The phone's own typeface for words, so the app draws at once with no network, in Hebrew as in English.

## Colors

A neutral pair of themes with one orange signal: warm white and ink for bright sun, asphalt and
off-white for the dark hours.

### Primary
- **Blaze Orange** (`signal`): the route being run on the map, and the one primary action of a
  screen ("Find my routes", "Start", "Save run"). Nothing else is orange. It is the same value
  in both themes. One exception, the owner's choice (Dec 7, 2026): the 10px dot on the run
  screen's Share button while the run is being shared live ("orange, not blue and not black").
  It is a mark beside the words "Sharing live", never the only sign of the state.
- **Burnt Blaze** (`signal-ink`, `signal-ink-dark`): orange for words and thin lines on a light
  or dark surface, such as links. The plain signal is too light to be read as small text on white.

### Secondary
- **Route Blue, Route Magenta, Route Teal** (`route-1`, `route-2`, `route-3` and their dark
  forms): the three routes offered side by side, while the runner is choosing. None is orange,
  so a route swatch is never mistaken for a button. Once a route is chosen and run, it is drawn
  in Blaze Orange.

### Tertiary
- **Stop Red** (`danger`), **Go Green** (`success`), **Caution Ochre** (`warning`): states only.
  Red for End run and for deleting; green for a paused run ready to resume and for "saved";
  ochre for a warning line. They colour words and one armed button, never a decorative tint.

### Neutral
- **Warm White** (`canvas`): the ground of every full page.
- **Paper** (`surface`): sheets, dialogs, the run panel, anything that floats over the map.
- **Stone** (`well`): the trough of a segmented control, a text field, a pressed row, a quiet button.
- **Ink** (`ink`), **Graphite** (`ink-2`), **Slate Pencil** (`ink-3`): text in three steps. Ink
  for names and numbers, Graphite for sentences, Slate Pencil for small labels and hints.
- **Hairline** (`line`): the 1px divider between rows and under headers. Decorative only.
- **Edge** (`line-strong`): the border of anything that must be seen to be used, such as an
  unchosen chip, a text field's outline, a switch that is off. At least 3 to 1 on its ground.
- **Asphalt** (`canvas-dark`), **Night Panel** (`surface-dark`), **Night Stone** (`well-dark`),
  **Headlamp White** (`ink-dark`) and the two greys under it: the same roles before dawn.
- **Chrome** (`panel`, `panel-dark`) with **Headlamp White** on it (`on-panel`): the surfaces
  that are dark in both themes, such as the menu, the turn banner, the countdown, the brand pill.

### Named Rules
**The One Blaze Rule.** Orange appears on the route being run and on one primary action per
screen. A switch that is on, a chosen chip, a progress bar, an avatar and a tick are ink (or
Headlamp White at night), not orange.

**The Nineteen Rule.** White writing sits on Blaze Orange only at 19px bold or larger (3.2 to
1, enough for large bold text and not for anything smaller). Anything smaller on orange is Ink
(5.8 to 1), or is moved off the orange.

**The Edge Rule.** A colour that fills something never sits straight on Stone: orange on Stone
is 2.8 to 1. Filled actions sit on Paper or Warm White.

**The Map Legibility Rule.** Nothing is written straight onto the map. Words over the map sit
on Paper or Chrome with a hairline; a route line wears a dark casing (`route-casing`), because
orange alone is 2.8 to 1 on the day map's land and 1.8 to 1 on its water.

Measured pairs (Nov 30, 2026): Ink on Warm White 17.7, Graphite on Stone 8.3, Slate Pencil on
Paper 5.5 and on Stone 4.8, Burnt Blaze on Stone 4.8, Edge on Stone 3.4; at night Headlamp
White on Night Panel 16.0, the small grey on Night Stone 5.8, orange on Asphalt 5.9.

## Typography

**Telemetry Font:** Barlow Condensed 700 italic (a 16 KB file kept inside the app, `fonts/`),
then the text stack.
**Text Font:** the phone's own: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI",
Roboto, sans-serif`. On an iPhone this is San Francisco, with its own Hebrew.
**Mono Font:** `"SF Mono", ui-monospace, Menlo, monospace`, for the sign-up code and the build number.

**Character:** a race-clock face for the numbers and the phone's plain sans for everything
said in words. No typeface is fetched from a server, so the app draws at once with no network.

### Hierarchy
- **Telemetry hero** (700 italic, 88px, 0.92, tracking -0.03em, equal-width digits): the one
  number of the run screen, the distance run.
- **Telemetry large** (72px): the distance on the finish card.
- **Telemetry medium** (44px): the total on My runs, the distance to the next turn.
- **Telemetry** (32px): the strip of three under the hero (time, pace, to go), and the strip
  on the finish card and a run's own page.
- **Telemetry small** (28px): a number inside a row or a route card.
- **Display** (700, 28px, 1.15, -0.02em): the finish card's heading, an empty state, the welcome.
- **Headline** (700, 22px, 1.2, -0.02em): the title of a page, a sheet or a dialog.
- **Action** (700, 19px): the primary action. Never smaller: see the Nineteen Rule.
- **Title** (700, 17px, 1.25): a route's name, a row's name, the turn instruction.
- **Body** (400, 15px, 1.5): sentences. Lines of 65 to 75 characters at most on a wide screen.
- **Control** (600, 15px): secondary buttons, chips, segmented choices. Text typed into a field is 16px, so the iPhone does not zoom.
- **Caption** (400, 13px, 1.4): hints and the second line of a row.
- **Label** (600, 11px, +0.06em, capitals): the word under a number ("PACE", "TO GO") and the
  small word that says what kind of route a card is. Slate Pencil, no fill, no border.

Weights are 400, 600 and 700 only (the cover's headline apart). Sizes are these fourteen and no others,
with two that give way on a small screen: the telemetry hero is 64px on a screen under 700px high or
held sideways, and the strip of three is 26px on a phone under 360px wide. The cover keeps its own sizes.

### Named Rules
**The Even Digits Rule.** Every number that changes or is compared with another is set in the
telemetry face with `font-variant-numeric: tabular-nums`: the run screen, cards, the finish
card, My runs, totals, the distance field.

**The Number Leads Rule.** On a telemetry strip the number is at least two and a half times
the size of its label, and the label sits under it.

**The Hebrew Rule.** Under `[dir="rtl"]` letter-spacing is 0 everywhere and capitals do not
apply; a number keeps left-to-right order inside right-to-left text.

## Layout

The map is the page. On a phone it fills the screen edge to edge, and everything else floats
over it or rises from the bottom.

- **Thumb zone.** The primary action is pinned to the foot of the screen or sheet, full width,
  56px high, above the safe area. Choices sit just above it. Only the search field and the menu
  live at the top.
- **Map priority.** While planning, the sheet rests at half the screen or less and can be
  pulled down to a peek. On the run, the bottom panel takes no more than 36% of the height, and
  the runner's own dot is placed in the free space between the turn banner and the panel, never
  under either.
- **Telemetry.** One hero number, then a strip of three equal columns divided by vertical
  hairlines. No box around a number.
- **Lists.** Rows divided by a hairline, 56px or taller, the whole row tappable. No card per row.
- **Pages.** A page has a Headline at the top and Titles for its sections. Reading pages (Terms,
  Install) are a 680px column of Body text. Running pages (My runs, a run, Profile) open with a
  telemetry number.
- **Spacing.** Steps of 4, 8, 12, 16, 24, 32, 48, and no value between them. Related controls
  are 8 or 12 apart; groups are 24 apart; a section starts 32 below the last. A screen edge is
  16, and a sheet or a dialog keeps its content on that same 16 with 24 above and below; a
  route card is padded 12 so its lines keep their width; the finish card 24. Under 4px a value
  is an optical nudge only (a drawn icon set straight, the pixel a thicker border takes given
  back), never a gap between two things. `tests/test-offline.mjs` fails when a padding, margin or gap leaves the steps.
- **Targets.** Every control is at least 44 by 44 points; the run screen's buttons are 56 high.
  A text link or a small pin keeps its size and answers in an invisible area of 44 points around it.
- **Direction.** Logical properties only (`margin-inline`, `padding-inline`, `inset-inline`,
  `text-align: start`), so Hebrew mirrors without a second set of rules.
- **Dialogs.** On a phone a dialog is a sheet that rises from the foot of the screen, so its
  actions are under the thumb; from 900px it is a card in the middle.
- **Wide screens.** From 900px the menu is a rail at the side the page starts from (the left in
  English, the right in Hebrew) and the sheet becomes a column beside it; the same tokens apply.
- **A phone held sideways** (the website; the iPhone app stays upright): the run panel is a
  column at the far side and the turn banner keeps the near corner, so the map is not covered.
- **What lies over the map is measured, not assumed.** During a run the map is told at every
  position how much of it the banner and the panel cover (`runMapPadding` in `js/app.js`), and
  centres on what is left.
- **Motion.** State changes take 150ms and a sheet 250ms, easing out, on `transform` and
  `opacity`. Under `prefers-reduced-motion` nothing moves; the change is immediate.

## Elevation & Depth

Flat by default. Depth says one thing: this floats over the map. Inside a sheet, a page or a
dialog nothing has a shadow; rows and groups are separated by hairlines and space.

### Shadow Vocabulary
- **Float** (`box-shadow: 0 1px 2px rgba(17,19,21,0.10), 0 4px 12px rgba(17,19,21,0.10)`): the
  search field, map buttons, the turn banner, the Start-point pill, a toast.
- **Sheet** (`box-shadow: 0 8px 32px rgba(17,19,21,0.20)`): the bottom sheet, the run panel, a dialog.
- **At night** a shadow cannot be seen on asphalt, so both levels add a 1px ring of the night
  hairline (`0 0 0 1px rgba(255,255,255,0.10)`) and the surface is one step lighter than the ground.

### Named Rules
**The Float Rule.** A shadow means "over the map". If it is not over the map, it has none.

**The No Glow Rule.** No coloured shadow, no text shadow, no blur behind glass. Words over a
photograph are made readable by a dark veil on the photograph.

## Shapes

Three corners and a pill, each with one meaning.

- **Pill** (999px): an action or a choice the thumb presses: the primary action, chips.
- **Control** (12px): buttons that are not the primary action, text fields, segmented controls, the run screen's buttons.
- **Surface** (18px): sheets, dialogs, route cards, the turn banner. A sheet rounds its top corners only.
- **Small** (8px): the chosen segment inside its trough, a thumbnail, a map label.
- A circle is used for an avatar, a map pin and the round map buttons.
- Borders are 1px: Hairline to divide, Edge to outline a control. The chosen one of a set is
  shown by an Ink fill or a 2px Ink outline, not by a coloured ring.

## Components

### Buttons
- **Primary action:** Blaze Orange pill, 56px high, full width, white Action text (19px bold).
  One per screen. Disabled: Stone with Slate Pencil text, and the label says why ("Set a start point first").
- **Secondary:** Stone, 12px corners, 48px high, Ink Control text. On Chrome: a 1px Headlamp White outline.
- **Run buttons** (Mute, Pause, End run): Stone, 56px high. Paused shows Go Green words; End
  run shows Stop Red words and, armed for its second tap, a Stop Red fill with white words.
- **Text link:** Ink with a 1px underline; a destructive one in Stop Red. A 44px invisible strip around it.
- **Two taps for what cannot be undone.** End run, Delete run (on the finish card and on a
  run's page) and Delete my account ask for a second tap: the first changes the words to "Tap
  again to …" for three seconds and does nothing else; left alone, the control is itself again.
- **Focus:** a 3px Ink outline 2px away (`:focus-visible`), Headlamp White on Chrome and at night.
- **Pressed:** the fill goes one step darker; no movement.

### Chips
- **Style:** pill, 44px high, Paper with an Edge border, Ink Control text.
- **Selected:** Ink fill with Paper text (at night Headlamp White with Asphalt text).

### Segmented control
- **Style:** a Stone trough with 12px corners; the chosen segment is Paper with 8px corners and
  the Float shadow's first layer. Each segment 44px high. The chosen one's explanation is written under the trough.

### Wheel
- **What it is for:** choosing the distance or the time in the planner, and the distance in the
  Laps dialog. Nothing is typed. The form is the phone's own timer: upright columns of numbers
  under a band (Uri's picture, Dec 14, 2026).
- **Closed (the planner):** a Stone box 64px high with the choice in Telemetry medium and its
  unit as a Control word ("5 km", "1 h 30 min"), and a small arrow at its far end. A tap opens
  the wheel under it and lifts the sheet so all of it is in view, above the primary action's
  bar; a second tap, Escape, or the primary action closes it, and the sheet goes back to where
  it rested. In the Laps dialog the wheel is always open and has no box; the dialog asks "How
  far do you want to run?" in either unit.
- **Open:** five rows of 44px (220px) in the same Stone box, under a hairline. Two columns:
  kilometers and tenths (or miles and tenths), hours and minutes in fives, or (the pace)
  minutes and seconds in fives. The row under the
  band is the choice: Ink, Telemetry small. The rows above and below are Slate Pencil at four
  fifths of that size and fade toward the ends; each still takes a 44px tap. The band is the
  chosen segment's colour (`seg-on`) with 8px corners, 16px in from the box's sides. The unit
  is a Control word on the band; a distance has one, a time has one after each column.
- **Two lanes:** the columns share the box's whole width, so a flick anywhere on it turns the
  column under the thumb. The figures meet at the seam between the lanes, a little left of the
  middle (`--seam`: 24px for a distance, 40px a pace, 16px a time) so the figure and its unit
  are centred. Off the band the two figures of a row shrink toward their own lane, so they part
  ("6 .1"), and a row does not read as a value that is not offered.
- **Rules:** the columns read left to right in every language (5, then .3). The wheel has ends
  (after .9 it stops). A column turned past a limit springs back once the wheel is at rest, and
  the planner never sees a value outside the limits. Nothing is remembered: it opens on the same
  value every time.
- **Without a swipe:** a tap on a row turns the column to it; each column has an unseen slider
  for the arrow keys and a screen reader, which is told the whole value ("8.3 km"). A mouse's
  wheel turns the column under it; a mouse can drag it. Reduce Motion: nothing glides.
- **The pace** (a run by time) has a box and a wheel of its own, a step (12px) under the
  time's: 3:00 to 10:00 a kilometer, 5:00 to 16:00 a mile. Until a pace is chosen the box says
  "Pick a pace" in Control words (nothing is assumed); opening the wheel chooses the pace it
  stands on (the runner's usual pace when the journal has one, else 6:00 a kilometer or 10:00 a
  mile). There are no named paces: the wheel is the only way to choose (Uri, Dec 15, 2026). One
  wheel is open at a time.
- **A run by time:** a tap on Time lifts the sheet so the pace's box is in view above the
  primary action. Until a pace is chosen the primary action is disabled and says
  "Pick a pace first"; no line in Stop Red is shown. Once it is, the distance it makes stands in
  the time's own box, under the time, in Caption and Graphite ("About 4.6 km"). Back on Distance, the sheet Time lifted goes back to where it rested
  and the map is seen again; a sheet the runner lifted stays up.
- **On a short screen** (under 640px high) the Laps dialog's wheel shows three rows, so the
  dialog fits.
- **The phones** give a tick under the finger as each row passes the band; the website has none.

### Route card
- **One layer.** Paper, 18px corners, a hairline border; the chosen card has a 2px Ink border.
  No ring, no fill inside it other than the primary action.
- **Order:** the route's name as a Title beside its colour; under it the distance in Telemetry
  small with its unit and, at the far end of that line, the kind of route as a Label (never a
  label over the name); the facts as Caption lines; the height profile in the route's colour.
- **The chosen card** carries the primary action, "Choose this route", which opens the route's
  sheet with the two things the product offers: run it now, or download it for later.
  The sheet says nothing the card has said: the route's name as its title, the two actions,
  and one quiet row of links (the voice, a demo run, report a problem, back to the routes).

### Telemetry strip
- Three equal columns divided by vertical hairlines; number over Label; no box. Used on the
  run screen, the finish card, a run's page and the profile's totals.

### Finish card
- **Order:** the heading ("Run complete", or "Run ended" when the route was not finished) as
  Display; 4px under it the route's name as a Title and the town of the start as a Caption in
  Slate Pencil (a route with no name, or a start the map names no town for, leaves its line
  out); the line that was run, drawn on the card itself; the distance in Telemetry large; the
  strip of time and pace; then the actions. On a screen under 640 points high the drawing is
  64 high and the distance is Telemetry medium (44px), so every action is in sight without scrolling.
- **Actions:** "Save run" is the primary action. "Take me back to the start" is a Secondary,
  shown when the run ended away from its start. "Delete run" is a Stop Red text link and takes
  two taps. A demo run has "Done" alone, under "Demo runs are not kept."

### Run panel
- Four rows and no more: the progress line, the hero number, the strip of three, the run
  buttons, and "Take me back to the start". A note about the run (keep the screen on, or what
  the phone does when locked) is shown for ten seconds as the run starts, then makes room for
  the map. "Something wrong here? Report it" is offered while the run is paused.

### Turn banner
- Chrome with 18px corners and the Float shadow: the arrow in Blaze Orange, the distance to
  the turn in Telemetry medium, the instruction as a Title, the street as a Caption in the
  second Chrome grey. Its alert state is a Stop Red fill with white words.

### Bottom sheet and dialogs
- Paper, top corners 18px, the Sheet shadow, a 40px handle. A dialog is the same surface over a
  veil of Ink at 45%. Nothing inside either has a border and a fill at once.

### Inputs / Fields
- **Style:** Stone, 12px corners, 48px high, 16px Ink text, placeholder in Slate Pencil (set
  explicitly: the browser's default grey fails at night).
- **Focus:** a 2px Ink outline; the fill becomes Paper.
- **Error:** a 2px Stop Red outline and a Caption in Stop Red that says what to do.

### Switch
- 48 by 28. Off: an Edge-coloured track. On: an Ink track (Headlamp White at night). The knob
  is Paper (Asphalt on the night's on state). Never orange.

### List rows
- A Title or Body line with a Caption under it, the control at the far side, a hairline under
  the row. The chosen row of a set shows an Ink tick at the far side. Used for Settings, voices,
  downloaded routes, running spots and the runs of My runs (with a 56px thumbnail of the track).

### Notes
- A plain Caption in Graphite under the thing it explains. A warning adds the word in Caution
  Ochre. No tinted box. What a switch could not do is said in its own row's Caption (why it is
  off, what turning it on does), never in a passing message: a message raised over a page lies
  behind the page.

### Map overlays
- **Route being run:** 7px Blaze Orange over an 11px dark casing; the part already run in the
  done grey.
- **Routes offered:** 5px in the three route colours over a 9px casing; the chosen one is
  drawn last and thicker.
- **The runner:** the blue dot with a white ring that every map uses for "you are here"
  (`#0b5fff`). It is the one blue thing on the run screen, and it must not be orange: it rides
  on the orange line. Start and finish pins keep their forms.
- **Map buttons:** round, 44px, Paper with the Float shadow.
- **The phone's own status bar over the map (Android):** where the map lies under Android's clock
  and icons (the planner, the run), a band of Warm White at 94% lies behind them, a little
  higher than the status bar (its height times 1.15), fading out before the first control; by
  night's dark map it is Chrome and the icons are white. It is the Map Legibility Rule applied
  to the one thing on the map the app does not draw. Under a sheet's veil and the finish card it
  dims with the rest. (The iPhone keeps its bar as approved.)
- **The phone's own strips, before Android 15** (approved by Uri, Dec 13, 2026): an older
  Android keeps a strip of its own at the top and at the foot of the screen, beside the page
  and not over it. Each takes the ground it stands beside, never Android's default grey or
  black. Top: Warm White (the theme's canvas) with dark icons over a bright page or map; Chrome
  with white icons over the cover's photograph and the night map; the dark theme's canvas in
  the dark theme. Foot: the theme's canvas, as the sheet or page above it, with a dark gesture
  bar in the bright theme; Chrome under the cover. There is no band on these phones: the map
  does not run under the bar.

### Navigation
- The menu is Chrome with the white hand-drawn icons, a Control label beside each. The item
  of the open page has a lighter Chrome ground, no stripe.

### Cover
- The photograph, the headline and the words stay; the headline keeps its own heavy weight
  (900), the one place heavier than 700. The veil on the photograph carries the headline's
  contrast (no text shadow); the mode card is solid Chrome at 88% with a hairline (no
  blur behind it); "Plan my run" is the primary action as everywhere else (no glow).

## Do's and Don'ts

### Do:
- **Do** keep one orange thing per screen besides the route: the primary action.
- **Do** set every changing or compared number in the telemetry face with equal-width digits.
- **Do** put the primary action at the foot of the screen, 56px high, and keep every control at least 44 by 44 points.
- **Do** divide lists with a 1px hairline and space, and outline usable controls with the Edge colour (3 to 1 or better).
- **Do** check every new pair of colours for WCAG AA in both themes, and anything over the map against the day map and the night map.
- **Do** use logical properties so the screen mirrors in Hebrew, and reset letter-spacing to 0 under `[dir="rtl"]`.
- **Do** honour `prefers-reduced-motion`, and keep a visible `:focus-visible` outline on every control.
- **Do** show Uri the current state beside the proposed one, and wait for his approval, before any change to the look (his standing instruction of Nov 25, 2026).

### Don't:
- **Don't** alter the RTT head logo, the hand-drawn white line-art menu icons (from `img/install-outline.png`), the cover page's words, or the cover's photographs (`img/cover-runners.jpg`, `img/cover-phone.jpg`).
- **Don't** show the code's own words (`run`, `tour`) in the interface, add marketing superlatives, or change the wording "Sign up" and "Log in".
- **Don't** fetch a typeface, a stylesheet or a script from another server. No Tailwind, no framework: semantic variables and classes in `css/style.css`.
- **Don't** use purple or indigo gradients, gradient text, coloured glows, blur behind glass, or a coloured stripe down the side of a card.
- **Don't** set grey text on a grey ground below 4.5 to 1, and don't write white on orange below 19px bold.
- **Don't** put a bordered card around each row of a list, a box around a number, or a card inside a card.
- **Don't** write a colour, a corner, a shadow or a size by hand where a token exists.
- **Don't** use orange for a state (on, chosen, progress). Orange is the route and the one action.
