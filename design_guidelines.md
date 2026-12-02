# CC Wellbeing Check-In System - Design Guidelines

## Design Approach

**Selected System**: Material Design principles adapted for accessibility and simplicity
**Justification**: Mobile-first utility app requiring accessibility for elderly users, clear status indicators, and reliable interaction patterns. Material Design provides tested mobile patterns with strong accessibility foundations.

## Typography

**Font Family**: Inter (via Google Fonts CDN)
- Primary: Inter (400, 500, 600)
- Hierarchy optimized for readability

**Scale**:
- Display: text-4xl (36px) - Onboarding headlines
- H1: text-2xl (24px) - Screen titles
- H2: text-xl (20px) - Section headers
- Body: text-base (16px) - Primary content
- Small: text-sm (14px) - Timestamps, metadata
- Tiny: text-xs (12px) - Disclaimers only

**Weight Usage**:
- Semibold (600): Screen titles, CTA buttons
- Medium (500): Status labels, navigation
- Regular (400): Body text, descriptions

## Layout System

**Spacing Primitives**: Tailwind units of 2, 4, 6, 8, 12, 16
- Micro spacing: space-y-2 (buttons, form labels)
- Component spacing: space-y-4 (form fields, list items)
- Section spacing: space-y-6 to space-y-8 (card content, page sections)
- Screen padding: p-4 (mobile), p-6 (tablet+)
- Large separations: gap-12, gap-16 (between major sections)

**Grid System**:
- Single column mobile (base)
- Maximum 2-column tablet (md:grid-cols-2) for organization dashboards only
- All user-facing flows remain single column for simplicity

**Max Widths**:
- Mobile-first: Full width with p-4
- Desktop: max-w-md (448px) centered for check-in flows
- Organization dashboards: max-w-4xl for data tables

## Component Library

### Status Check-In Buttons
**Critical Component** - The core interaction:
- Large touch targets: min-h-24 each
- Full-width cards with rounded-2xl
- Icon + Label layout (vertical center)
- Icons: 32px size (w-8 h-8)
- Clear visual separation: space-y-4 between options
- Tap feedback: scale transform + opacity change
- Must work for colorblind users: icons + text labels mandatory

### Navigation
- Bottom navigation bar (mobile): Fixed, 3-4 items max
- Icons from Heroicons (via CDN)
- Active state: filled icons + label
- Inactive: outline icons

### Feed Cards
- Minimal card design: rounded-xl, border
- Avatar: w-12 h-12 rounded-full
- Status indicator: Colored badge (16px circle) overlapping avatar
- Content: Name (semibold), timestamp (text-sm), optional note
- Tap entire card to view details
- Loading skeleton: pulse animation

### Forms
- Labels: text-sm, medium weight, mb-2
- Inputs: Full width, h-12, rounded-lg, border-2
- Focus state: Ring with 2px offset
- Error state: Red border + error text below (text-sm)
- OTP input: 6 large boxes (grid-cols-6, gap-2)
- Mobile optimized: inputmode="numeric" for phone/OTP

### Alerts & Modals
- Bottom sheet style (mobile)
- Centered modal (desktop)
- Backdrop: semi-transparent overlay
- Red alert panel: Distinct treatment with helpline buttons
- Support resources: List of tap-to-call buttons (h-12 each)

### Buttons
**Primary CTA**: 
- h-12, rounded-lg, full width on mobile
- Semibold text-base
- When on images: backdrop-blur-md, semi-transparent background

**Secondary**: 
- h-12, rounded-lg, outlined variant
- Medium weight text

**Icon Buttons**:
- w-10 h-10, rounded-full for avatars/settings
- w-12 h-12 for critical actions

## Images

**Profile Avatars**:
- Default placeholder: User initials on colored background
- Uploaded: w-12 h-12 (feed), w-24 h-24 (profile), rounded-full

**Check-In Images** (optional attachment):
- Thumbnail in feed: w-full aspect-video, rounded-lg
- Full view modal: max-h-96, centered

**Onboarding Illustrations**:
- Simple, calming illustrations (use placeholder for now)
- Screen 1: Welcome - illustration of connected people
- Screen 2: Privacy - illustration of locked/secure connection
- Screen 3: Check-ins - illustration of status options
- Illustrations: max-w-sm, centered, mb-8

**No hero image required** - This is a utility app, not marketing site.

## Accessibility Implementation

- Minimum touch targets: 44x44px (following iOS HIG)
- Color contrast: WCAG AAA where possible (4.5:1 minimum)
- Focus indicators: 2px ring on all interactive elements
- Status never conveyed by color alone: Always icon + text
- Form errors: Visible text + aria-live announcements
- Skip navigation links for keyboard users
- Semantic HTML: nav, main, section, article elements

## Animation Strategy

**Use sparingly** - Clarity over delight:
- Skeleton loaders: Subtle pulse for loading states
- Modal/sheet entry: Simple slide-up (200ms ease-out)
- Button feedback: Quick scale(0.95) on tap
- Status transitions: 150ms fade between states
- Page transitions: Simple fade (avoid complex animations for elderly users)

**No animations** on:
- Check-in status buttons (instant feedback critical)
- Alert displays (immediate visibility needed)
- Feed updates

## Key Screen Patterns

**Check-In Screen**: 
- Fixed header with date
- Three status buttons (dominant, centered)
- Optional note field (appears after selection)
- Submit button at bottom

**Feed Screen**:
- Pull-to-refresh enabled
- Infinite scroll (20 items per load)
- Empty state: Friendly prompt to invite connections
- Loading: Skeleton cards

**Organization Dashboard** (desktop optimized):
- Two-column grid for stats vs. team feed
- Data visualization: Simple bar/pie charts
- Export buttons: Secondary style

**Onboarding Flow**:
- Progress indicator: Steps 1/4, 2/4, etc. (top)
- Single focus per screen
- Large "Continue" button (always visible, not requiring scroll)
- Skip option: text-sm link (top-right)

This design prioritizes accessibility, speed, and clarity - essential for a wellbeing tool serving diverse users including elderly and non-technical populations.