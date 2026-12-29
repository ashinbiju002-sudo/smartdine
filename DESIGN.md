---
name: SmartDine
description: Warm cream and terracotta system for restaurant booking in Kochi
colors:
  terracotta: "#c85a32"
  terracotta-fill: "#b4502b"
  terracotta-deep: "#a84325"
  peach-soft: "#f9e4d8"
  peach-tint: "#fcf2eb"
  cocoa: "#541e1b"
  espresso: "#2e1d18"
  cream: "#faf5ef"
  ivory: "#fffcf8"
  sand: "#f4e3d5"
  well: "#f2e9df"
  inset: "#f8efe6"
  ink: "#302520"
  ink-soft: "#4a3b33"
  muted: "#76665b"
  faint: "#a08f82"
  line: "#e8ded5"
  line-strong: "#d9cbbe"
  sage: "#52734d"
  sage-soft: "#ebf1e7"
  brick: "#b93838"
  brick-soft: "#fbeaea"
  honey: "#e9a23b"
  honey-text: "#96580c"
  honey-soft: "#fcf1de"
  slate-blue: "#3b5b8c"
  brand-orange: "#ff4500"
  brand-navy: "#090f26"
typography:
  display:
    fontFamily: "Bebas Neue, Plus Jakarta Sans, Impact, Arial Narrow, sans-serif"
    fontSize: "clamp(2.5rem, 1.2rem + 5.2vw, 5rem)"
    fontWeight: 400
    lineHeight: 0.92
    letterSpacing: "0.01em"
  headline:
    fontFamily: "Plus Jakarta Sans, DM Sans, system-ui, sans-serif"
    fontSize: "clamp(1.75rem, 1.4rem + 1.2vw, 2.25rem)"
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: "-0.015em"
  section:
    fontFamily: "Plus Jakarta Sans, DM Sans, system-ui, sans-serif"
    fontSize: "clamp(1.375rem, 1.15rem + 0.8vw, 1.75rem)"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Plus Jakarta Sans, DM Sans, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  body:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  button:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
rounded:
  sm: "10px"
  control: "14px"
  card: "20px"
  modal: "24px"
  banner: "28px"
  pill: "999px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "40px"
  section: "72px"
components:
  button-primary:
    backgroundColor: "{colors.terracotta-fill}"
    textColor: "#ffffff"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
  button-primary-hover:
    backgroundColor: "{colors.terracotta-deep}"
    textColor: "#ffffff"
  button-ghost:
    backgroundColor: "{colors.ivory}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
  button-ghost-hover:
    backgroundColor: "{colors.peach-tint}"
    textColor: "{colors.terracotta-deep}"
  button-large:
    padding: "16px 28px"
    rounded: "{rounded.control}"
  button-small:
    padding: "8px 16px"
    rounded: "12px"
  card:
    backgroundColor: "{colors.ivory}"
    rounded: "{rounded.card}"
    padding: "24px"
  chip:
    backgroundColor: "{colors.ivory}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.pill}"
    padding: "8px 16px"
  chip-selected:
    backgroundColor: "{colors.peach-soft}"
    textColor: "{colors.terracotta-deep}"
  time-slot:
    backgroundColor: "{colors.ivory}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
---

# Design System: SmartDine

## Overview

**Creative North Star: "The Set Table"**

A SmartDine page is a table laid before the guest arrives: a warm cloth, plain crockery, and the food as the brightest thing on it. Cream and ivory surfaces stay quiet so dish photography carries the appetite. Terracotta marks what to do next.

The interface is warm in material and plain in manner. It serves a diner choosing on a phone and restaurant staff working at a counter, so facts such as time, table and price are set as plainly as the food is shown. Estimates look like estimates.

The source of truth is `src/app/globals.css` (v5). The partner and admin areas build on the same tokens in `src/app/partner/partner.css`.

**Key Characteristics:**
- Cream page, ivory cards, cocoa headings, espresso text.
- One action colour: terracotta.
- Food photography supplies the saturated colour.
- Rounded, softly lifted cards; pill shapes for choices.
- Status is always given in words as well as colour.

## Colors

Earth tones from clay, cream and coffee, with muted sage, brick and honey for status.

### Primary
- **Terracotta** (#c85a32): large fills, borders and charts. White on it reaches only about 4.2:1, so it never carries small text.
- **Fired Terracotta** (#b4502b): every filled button and selected fill, at about 5.1:1 with white.
- **Deep Terracotta** (#a84325): terracotta text on cream, and button hover.
- **Soft Peach** (#f9e4d8) and **Peach Tint** (#fcf2eb): selected and hover backgrounds.

### Neutral
- **Cream** (#faf5ef): the page. **Ivory** (#fffcf8): cards, inputs, menus.
- **Sand** (#f4e3d5), **Well** (#f2e9df), **Inset** (#f8efe6): secondary surfaces, tracks and insets.
- **Cocoa** (#541e1b): headings. **Ink** (#302520): text. **Soft Ink** (#4a3b33): long copy.
- **Muted** (#76665b): supporting text. **Faint** (#a08f82): icons and disabled marks only.
- **Line** (#e8ded5) and **Strong Line** (#d9cbbe): dividers and control borders.
- **Espresso** (#2e1d18): footer and other dark surfaces.

### Status
- **Sage** (#52734d): available, confirmed. **Brick** (#b93838): cancelled, errors.
- **Honey** (#e9a23b): star and pending fills. Honey as text is #96580c.
- **Slate Blue** (#3b5b8c): the selected table on floor plans, and neutral status.

### Brand
- **Logo Orange** (#ff4500) and **Logo Navy** (#090f26): the cloche mark and wordmark only.

### Named Rules
**The One Voice Rule.** Terracotta means "act" or "selected". It is never decoration.

**The Two Terracottas Rule.** Small white text sits on #b4502b, never on #c85a32.

**The Dark Scope Rule.** Espresso surfaces re-point the tokens through the dark scope in `globals.css`. Components do not get their own dark variants.

## Typography

**Display Font:** Bebas Neue
**Heading Font:** Plus Jakarta Sans
**Body Font:** DM Sans
**Mono Font:** IBM Plex Mono, for booking references and table labels

All are self-hosted. The latin-ext files carry the rupee sign, so keep them.

### Hierarchy
- **Display** (400, 40 to 80px, 0.92): hero lines only, uppercase.
- **Headline** (600, 28 to 36px, 1.12): one per page.
- **Section** (600, 22 to 28px, 1.2): major page sections.
- **Title** (600, 18px; restaurant names 20px): cards.
- **Body** (400, 16px, 1.6): reading text.
- **Label** (400, 14px): supporting text. Badges are 12px at 600.
- **Button** (600, 15px): navigation uses the same size at 500.

### Named Rules
**The Hero Only Rule.** Bebas Neue appears in heroes. Never in cards, forms or navigation.

## Layout

The container is 1280px wide at most, with 20px side padding, 32px from 768px and 40px from 1200px. Spacing follows an 8px grid: 24px between blocks and between cards, 72px between major sections.

Two-column pages split at 900px with a 40px gap; the secondary column sticks. The restaurant list uses a 290px filter column. Below 900px filters move into a bottom sheet, and below 800px the main navigation moves to a fixed bottom bar. Card grids fill with columns of at least 250px.

## Elevation & Depth

Soft and low. Cards rest on a faint cocoa-tinted shadow plus a 1px line, and lift slightly on hover.

### Shadow Vocabulary
- **Small** (`0 1px 2px rgba(84, 30, 27, 0.05)`): ghost buttons, icon buttons.
- **Rest** (`0 4px 20px rgba(84, 30, 27, 0.06)`): cards.
- **Hover** (`0 10px 30px rgba(84, 30, 27, 0.12)`): interactive cards, with a 3px rise.
- **Overlay** (`0 18px 44px rgba(84, 30, 27, 0.14)`): menus, notifications.

### Named Rules
**The Warm Shadow Rule.** Shadows are tinted cocoa, never neutral black.

## Shapes

Corners grow with the size of the object: 14px for controls, 20px for cards, 24px for modals and sheets, 28px for banners. Pills (999px) are for things you choose between: chips, time slots, navigation items. Dashed borders mean absent or not final: empty states, full slots, estimates.

## Components

### Buttons
Solid and calm. 44px or taller by default, 40px small, 52px large.
- **Primary:** Fired Terracotta with white text. Hover darkens to Deep Terracotta; pressing scales to 0.97.
- **Ghost:** ivory with a Strong Line border. Hover turns to Peach Tint with terracotta text.
- **Danger:** ivory with Brick text, filling with soft brick on hover.
- **Disabled and busy:** 45% opacity when disabled; a spinner and `aria-busy` while sending.
- **Focus:** a 2px terracotta outline, offset 2px, shared by all controls.

### Chips
Pills with a Strong Line border. Selected chips use Soft Peach, a terracotta border and deep terracotta text, together with `aria-current` or a checked input.

### Cards
Ivory, 20px corners, 1px Line border, 24px padding, Rest shadow. Restaurant cards lead with a photo, then name, cuisines, area, cost for two and next free table.

### Inputs
Ivory with a Strong Line border and 14px corners. The label is always visible above the field.

### Navigation
Pill items in a translucent ivory header; the current page has a Soft Peach fill. Phones get a labelled bottom bar.

### Time slots and floor plan
The signature pair. Time slots are pills with the free table count underneath; full slots are dashed and struck through. The floor plan draws the restaurant's own room in 2D or 3D, with each table's state in words and colour and the diner's table in Slate Blue.

### Booking ticket
The confirmation is a ticket: a photo header, a monospace booking reference, dashed tear lines and the arrival QR code.

## Do's and Don'ts

### Do:
- **Do** use the tokens in `globals.css`. Canvas, 3D and payment-window code that needs literal values must match them.
- **Do** use #b4502b under white button text and #a84325 for terracotta text.
- **Do** state status in words next to its colour.
- **Do** mark estimates as estimates, with their basis.
- **Do** respect `prefers-reduced-motion` in every new animation.

### Don't:
- **Don't** use logo orange #ff4500 outside the logo.
- **Don't** use Faint #a08f82 for text people need to read.
- **Don't** give one screen two equally strong primary actions.
- **Don't** set Bebas Neue outside heroes.
- **Don't** add neutral grey or black shadows.
