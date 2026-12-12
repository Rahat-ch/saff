# Saff design plan

**December 11, 2026 · Design direction selected · Implementation pending**

Saff should be quick to start before the takbir and quiet enough to linger in after the salam. The reader is the heart of the experience. Give the Arabic, its meaning, and the reader’s own thoughts the most space.

## Three appearances, one Saff

**Mihrab is the default. Folio is Light. Isha is Dark.** All three use the same navigation, content, and prayer history. Changing appearance should feel like changing the light in the same room.

| Appearance | Visual direction | Where it shines |
| --- | --- | --- |
| **Default · Mihrab** | Deep green, warm gold, light through a pointed arch | The first experience of Saff and the main identity at trysaff.com |
| **Light · Folio** | Warm paper, olive ink, a painted valley at sunrise | Daytime reading and journaling |
| **Dark · Isha** | Midnight indigo, soft lavender, a courtyard reflected in water | Low-light reading after prayer |

### One fixed Saff icon

<img src="saff-icon.svg" width="80" height="80" alt="Saff’s gold Mihrab arch and three waveform strokes on deep green">

**The simplified gold Mihrab icon is Saff’s permanent identity.** Use [one vector master](saff-icon.svg) for Default, Light, and Dark. Keep the pointed arch and three waveform strokes in warm gold (`#F2D39D`) on deep green (`#0D2C22`). These colors are independent of the interface palette. The green field keeps the gold legible on Folio’s ivory background and consistent against Isha’s indigo.

Use the same icon on the phone, landing page, browser app, and favicon. Keep the source square and let the platform mask the corners. Distinguish the three appearances through imagery, interface colors, and reading surfaces.

[Compare all three boards](index.html) · [Artwork and generation prompts](imagery.md)

The theme assignments are decided. The behavior, interface details, and rollout below are proposals for implementation. The renders are visual references. Existing product features still need a place even when a board leaves them out.

## Appearance selection

Open **Appearance** from the home screen’s settings control. Show three labeled previews with a sample ayah, its meaning, and the primary button. Mark the selection with a check and a spoken label. Apply the choice immediately and remember it locally.

| Selection | In a light system appearance | In a dark system appearance |
| --- | --- | --- |
| **Default — Mihrab** | Mihrab | Mihrab |
| **Light — Folio** | Folio | Folio |
| **Dark — Isha** | Isha | Isha |

- Start new installs and upgrades without a saved preference in Mihrab. An unknown or missing value also resolves to Mihrab.
- Keep the three explicit choices fixed. **Decided December 11: no Follow device switch** for now. No clock, location, or prayer-time scheduling is needed.
- Switching appearance preserves the current ayah, scroll position, unsaved reflection, and recording state. Avoid a flash of another theme during launch, navigation, or return from the lock screen.
- The website opens in Mihrab. A compact appearance control can share the browser’s choice across the landing page, browser app, and privacy page. Phone and browser preferences stay independent.

## Visual system

![Mihrab default design with the landing page, icon, listening state, home screen, and reader](mihrab.jpg)

![Folio light design with ivory paper and an illustrated valley](folio.jpg)

**Use imagery at the entrance.** Crop the [arch](mihrab-art.jpg), [valley](folio-art.jpg), and [courtyard](isha-art.jpg) separately for desktop and phone. Keep the opening, sun, or reflection visible at narrow widths. Fade the image into the home background before the prayer list. Use a solid reading surface and keep artwork away from Quran text.

![Isha dark design with an indigo courtyard and a quiet reading surface](isha.jpg)

**Let typography do the work.** Use Amiri for Arabic with full diacritics and right-to-left shaping. Start at 32 pt with generous line height in the focused reader. Try 20–22 pt for the meaning and 16–17 pt for controls. Center short passages and right-align longer Arabic passages. Allow natural scrolling and text scaling. Never shrink or truncate a verse to fit a screen. **Decided December 11: Baskerville is the Latin display face in all three appearances** (the boards used Baskerville, Palatino and Hoefler Text), with Amiri for Arabic and SF Pro for interface text. Baskerville is built into iOS; the web needs a fallback such as Libre Baskerville.

### Starting colors

Use names based on what a color does. Each component should read the same names in every appearance.

| Role | Mihrab · Default | Folio · Light | Isha · Dark |
| --- | --- | --- | --- |
| Background | `#0C1D17` | `#FFFAF0` | `#10152C` |
| Primary text | `#FFF9E9` | `#263E31` | `#F7F5FF` |
| Secondary text | `#BBC6B9` | `#636958` | `#BCBFD7` |
| Accent | `#E9C68D` | `#8C5A25` | `#B7BFFF` |
| Primary button | `#EACD9C` | `#244A37` | `#C5CCFF` |
| Button text | `#152E23` | `#FFFBEF` | `#151832` |

All 12 text and button color pairs above exceed 4.5 to 1 on solid fills. The lowest is Folio’s secondary text at 5.47 to 1. Check text over artwork separately for each crop.

Define surfaces, dividers, focus, disabled, error, and destructive states alongside these colors. Use the same button placement and tap area across themes. Keep any motion slow and optional. Reserve the repeating pulse for active listening.

## The prayer experience

### Before prayer

The home screen shows the Saff mark, settings, a single **Start prayer** button, “Tap just before the takbir,” and recent prayers. Keep the button reachable without scrolling on small phones. Use simple rows with the prayer name, recited surahs, date, and any action needed.

For first use, show the model download, progress, and retry where the start action will be. Preserve microphone permission guidance, confirmation for silent prayers, and instructions for Tarawih and Qiyam. Keep the auto-stop preference accessible in settings. Returning during a recording should reopen the active session.

### During prayer

Keep the prayer name, listening state, elapsed time, “Lock your phone and pray,” and **Prayer finished**. Use subtle rings around a waveform. Provide a static equivalent when motion is reduced. Preserve the recording limit, auto-stop, manual finish, interruption recovery, and widget launch behavior.

### After the salam

1. **See what was recited.** Keep the prayer summary grouped by rak’ah, with surah names, verse ranges, and Al-Fatiha. Retain the current continuous reading option, prayer menu, analysis progress, retry, and offline states.
2. **Focus on an ayah.** Tap a verse to open the focused view shown in the boards. Show the prayer, rak’ah, surah, and actual verse reference. Previous and next follow the recited passage. For a partial passage, distinguish position from verse number. For example, show “Ayah 12” and “3 of 6 recited” for the third verse of a passage starting at 10. Back returns to the same place in the summary.
3. **Reflect in context.** Put “What stayed with you from this prayer?” directly below the meaning. Use one reflection per prayer, shared by the summary and focused view. Label it **Prayer reflection** so the scope is clear. Save drafts across navigation and theme changes. No note migration is needed.
4. **Share deliberately.** Keep community reflections collapsed. Preserve the separate Quran ID sign-in, passage selection, preview, and explicit publish action. Writing or saving a reflection never publishes it.

Use the existing Quran text and translation sources for production (M.A.S. Abdel Haleem, which the appearance previews also use). The boards show a sample translation documented in [the artwork notes](imagery.md). Render real text, including verse markers, from the app’s passage data. Keep bookmarks out of the first implementation unless the feature is built.

## Landing page

Lead with **“Return to what you heard in prayer.”** Follow with “Saff listens to the imam’s recitation. After prayer, revisit each ayah and reflect on its meaning.” Keep **Join the iPhone beta** prominent while TestFlight is the distribution channel. Keep **Try in browser** visible near it.

Below the hero, show the three moments in order using current product screenshots. Give the reader the largest example. Explain what stays on the phone, when connectivity is needed, and what happens if someone chooses to share. Retain accuracy evidence, privacy, source code, and required credits farther down. Make the browser’s need to keep the tab open clear.

Use the same product copy in all appearances. Adapt the layout to the art, with left-aligned copy beside the arch or courtyard and centered copy above the valley. On mobile, put the copy on a quiet surface if the crop interferes with legibility.

## Implementation order

| Step | Work | Ready when |
| --- | --- | --- |
| 1. Validate the reader | Prototype a short ayah, a long ayah, a partial passage, and an existing note in each appearance. | Arabic marks are intact, the meaning is easy to read, and a draft survives navigation. |
| 2. Build shared appearance support | Under `app/src/`, update `theme.ts`, `settings.ts`, `app/_layout.tsx`, and `ui.tsx`. Review the dark-only setting in `app/app.json`. Replace fixed status bar, navigation, and screen colors. | A saved choice applies throughout the app, including sheets, loading states, and the `saff://pray` entry point. |
| 3. Apply the mobile design | Update home, listening, prayer summary, focused reader, and sharing in `app/src/app/`. Keep the existing prayer storage and recognition flow. | A full prayer can be started, reviewed, and annotated in each appearance. |
| 4. Prepare the artwork | Export the approved Mihrab master for mobile, splash, widgets, and web. Create optimized crops for each theme and bundle mobile art locally. | Home loads offline and the same gold arch reads clearly from favicon to app icon size. |
| 5. Carry the design to web | Update `web/index.html`, `web/app/index.html`, `web/src/style.css`, and `web/public/`. Refresh the social preview and screenshots after the UI stabilizes. | Desktop and mobile layouts work in all three appearances, and both entry points reach the intended experience. |

## Release checks

- [ ] Confirm first launch, upgrade, relaunch, and all three manual choices.
- [ ] Check a small iPhone, a large iPhone, and narrow and wide browser windows. Verify large text, VoiceOver order, keyboard focus, reduced motion, and 44 pt mobile tap targets.
- [ ] Check text contrast on final crops and controls. Target at least 4.5 to 1 for normal text and 3 to 1 for large text and essential control outlines.
- [ ] Compare Arabic, verse markers, and translation against the source for short and long passages. Test a multi-rak’ah prayer and a passage that starts mid-surah.
- [ ] On a real phone, test widget start, lock and unlock, auto-stop, manual finish, interrupted recording recovery, offline recognition, and delayed text loading.
- [ ] Open an older saved prayer. Edit its reflection, change appearance, leave, and reopen. Verify the note survives and stays private until deliberate sharing.
- [ ] Switch through all three appearances and compare the app icon, header mark, and favicon with the approved gold Mihrab master. Check the arch and all three strokes at small sizes.
- [ ] Refresh landing page and store screenshots from the working app. Review the social preview, privacy wording, and app credits together.
