# App shell and chat overrides

This page overrides `design-system/brawn/MASTER.md` for every in-product view.
The generated master was produced by the local `ui-ux-pro-max` skill with a
standard density, balanced variance and 4/10 motion. Its landing-page pattern,
large hero spacing and shadow effects do not apply inside the product.

## Direction

- **Mood:** grounded, alert, calm. Brawn is a place for long working sessions,
  not a marketing page.
- **Style:** flat color blocks, one-pixel borders, restrained shadow only for
  popovers, modals and the thread-pane overlay. No decorative gradients.
- **Retained from the master:** Plus Jakarta Sans; teal as the focus/primary
  hue; hot orange as the action/attention accent; flat interaction language.
- **Adjusted for chat:** backgrounds use a lower-chroma mint-grey than the
  generated `#F0FDFA`, and primary buttons use darker teal `#0D766E` with white
  text so normal-size text clears WCAG AA. Orange is used as a solid badge with
  dark ink `#221004`, never as small white-on-orange text.

## Semantic color tokens

Defined in `apps/web/src/styles/tokens.css` for light and dark themes.

| Role | Light | Dark |
|---|---|---|
| Canvas | `#F0F6F4` | `#081614` |
| Surface / card | `#FFFFFF` | `#0F211E` |
| Primary | `#0D766E` | `#39D3C0` |
| On primary | `#FFFFFF` | `#04201C` |
| Accent solid | `#EA580C` | `#FB923C` |
| On accent | `#221004` | `#221004` |
| Body text | `#14322E` | `#E9F4F1` |
| Muted text | `#647D77` | `#86A49E` |
| Sidebar | `#0E3A36` | `#071412` |
| Rail | `#0A2C29` | `#050E0C` |
| Hero | `#0E3A36` | `#0D2C28` |

Unread/attention uses orange dot + weight change + optional count; never color
alone. Destructive actions use `#B42318` (light) / `#F87171` (dark). Focus rings
use the primary hue with a 3px soft halo. Avatar accents use eight fixed pairs
from the palette data and always keep white-ish text on deep fills.

## Type and density

- One family: Plus Jakarta Sans, 400/500/600/700/800; code uses system mono.
- Chat body: 14px / 1.58. Metadata: 10.5–12px. Never below 10px for meaningful
  text except compact keyboard hints.
- Sidebar rows are 32px high; touch targets in the mobile composer and action
  rows are 30–44px. Focus states are always visible for keyboard users.
- Content columns cap at ~980px for message timelines; Home caps at 1180px.

## Interaction rules

- Hover reveals message actions on pointer devices; touch devices and narrow
  screens always show actions inline below the message.
- Motion is limited to 120–200ms opacity/transform on popovers, modal entry,
  toasts and hover states. All of it collapses under
  `prefers-reduced-motion: reduce`.
- Links are limited to `http(s)` and render as React anchors; raw HTML in
  messages is never interpreted. Mentions are highlighted inline.
- Empty states explain what to do next rather than only stating emptiness.
- The UI says plainly when a capability is not in this release (Later, preview
  invites, public-only channels).

## Layout rules

- **Desktop ≥1181px:** 72px workspace rail, 280px channel sidebar, flexible
  conversation column, 440px thread pane beside it.
- **Tablet 761–1180px:** rail stays; sidebar becomes an overlay drawer opened
  from the top bar; thread pane overlays the conversation from the right.
- **Mobile ≤760px:** rail hides, bottom navigation shows Home/Activity/Threads/
  Later, the sidebar is a drawer, and the thread pane becomes a full-height
  sheet. Inputs and modals become bottom sheets under 760px.
- Activity and Threads are full pages, not popovers, so they remain usable on
  phones and in future native shells.

## Accessibility checks before calling a screen done

- Text contrast at least 4.5:1 for normal copy; placeholders are not the only
  labels for inputs.
- Every icon-only control has an accessible name and tooltip.
- Modal and palette focus move in, Escape closes, focus returns, background
  scroll is locked.
- Threads and notifications remain reachable without hover.
- No layout shift on hover; active states do not rely on color alone.
