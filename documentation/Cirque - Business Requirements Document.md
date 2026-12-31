# **Cirque — Business Requirements Document (BRD)**

Product: Cirque \| Platform: Mobile Web (Single Page Application / SPA) \| Reference Design: [hexa.alaug.com](https://hexa.alaug.com) \| Date: December 20, 2026  
\|---\|---\|

# **1\. Executive Summary & Product Overview**

* **Product Name:** Cirque  
* **Platform:** Web-based Single Page Application (SPA) highly optimized for mobile browsers, with responsive support across desktop environments.  
* **Core Concept:** An arcade-style precision-timing game driven by a stationary central radial spiral and reactive surrounding target circles.
* **Design Reference:** Primary UI architecture, home screen menu structure, and the "About" modal are modeled directly after [hexa.alaug.com](https://hexa.alaug.com).  
* **Typography:** Gotham is preferred; when it is not installed or supplied as a licensed webfont, the interface falls back to Avenir Next, Century Gothic, then the system sans-serif. Text throughout the app uses a bold weight.
* **Game Board Layout:** In-game visual composition will strictly follow the layout specified in the reference image (pending delivery by product owner).

# **2\. Home Screen Requirements**

| Component | Technical & Functional Specification |
| :---- | :---- |
| **Canvas Background** | Pure solid white (`#FFFFFF`) with the decorative spirals below; no texture or overlay interference. |
| **Menu Structure** | Layout modeled after [squared.alaug.com](https://squared.alaug.com): the Cirque icon (`cirque-spiral.svg`) and name side by side near the top, above a vertical column of equally wide buttons matching the combined icon and title width. The brand sits about 20px lower, with about 20px of extra space before the menu (slightly reduced on very short screens to keep controls visible). The buttons feature Play (start game), Stats, Tutorial, and More (Settings, About, Cross-promotion); Stats and Tutorial use the icons from [hexa.alaug.com](https://hexa.alaug.com). Each opens a dedicated screen with a header and back arrow; browser Back and direct links to `#play`, `#stats`, `#tutorial`, and `#more` are supported. |
| **Ambient Spiral Animation** | Each time the home screen is entered, the Cirque icon grows from zero size while rotating clockwise to its full size, then remains still. Standard uses `cirque-spiral.svg`; Neon uses `cirque-spiral-neon-icon.svg` at the same visual size. With reduced motion enabled, it appears at full size without animation. |
| **Background Spirals** | Five decorative spirals of varying sizes, 20–45 pixels in diameter, use the same artwork as the icon at 50% opacity. Each uses a solid color from the active theme's game target palette, with a different palette color for its charging arms and fired tips; the icon retains its gradient. They stay clear of the icon, title, and menu buttons, including during animation. At staggered intervals each alternates between charging and firing one arm and performing Explode with all five arms. With reduced motion enabled, they remain still. |
| **String Emission Loop** | At recurring idle intervals, a background spiral's selected arm or all five arms launch outward. |
| **Replenishment Cycle** | After firing, each affected arm smoothly regenerates into its spiral hub. |

# **3\. Core Gameplay Requirements**

## **3.1 Board Layout & Central Radial Pattern**

* **Layout Integrity:** Visual alignment, boundary constraints, and HUD positioning adhere to the game board reference specification.  
* **HUD & Controls:** Time is at the upper left and Score at the upper right of the play field. The bottom row has three equal, independently separated sections: Rotate, Fire, and Explode. Fire is the primary action: it has a solid purple fill with white text at rest and reverses to the theme background with purple text while charging. Explode keeps its own charged appearance. Fire charges and fires one arm; Explode charges and fires all five. Both use hold-to-charge and release-to-fire behavior. Footer labels and counts cannot be selected or opened in a copy menu when held; Rotate activates once per click, not repeatedly while held.
* **Board Input:** Holding or right-clicking anywhere in the game view does not select content or open a copy/context menu. The game controls retain their normal behavior.
* **Centerpiece:** The game spiral uses the same five sweeping arms and gradient colors as `cirque-spiral.svg` in Standard mode and the same arm shapes and Neon gradient colors as `cirque-spiral-neon-icon.svg` in Neon mode, without the artwork's glow. On each game start it grows from zero to full size with one clockwise entrance turn, matching the home icon's 0.8-second duration and easing, then stays still. With reduced motion enabled it appears at full size immediately without the entrance turn. All five arms take turns aiming and firing in sequence, wrapping back to the first after the fifth; a subtle aura marks the next arm to fire, and the charging and firing animations remain visible in both themes.
* **Outer Guide:** The dashed outer circle is hidden by default and can be shown with the Show target ring setting. When shown, it remains at full size throughout the game and, after the centerpiece entrance, slowly rotates clockwise at 0.105 radians per second together with the targets, without changing its radius.
* **Rotational Dynamics:** The primary central spiral does not rotate during active play after its entrance. Surrounding targets move together around the outer guide and spin around their own centers only while entering and exiting.

## **3.2 Target Spirals Lifecycle**

* **Spawning Bounds:** Targets spawn circumferentially around the central spiral pattern and continue moving clockwise with the outer guide after spawning.
* **Scale-In Animation:** No targets are visible at game start. The first six enter one by one after the centerpiece entrance, then normal spawning resumes. Each target scales from an initial radius of 0px up to a maximum radius of 20px over 1.1 seconds, then holds at full size.
* **Target Artwork:** Regular targets spin clockwise into view as miniatures of the icon's five sweeping spiral arms and remain still at full size. All five arms use one solid color per target, retaining the existing Standard and Neon slot color patterns without gradients. After the initial six targets, every eighth subsequent spawn is a special target depicting the full spiral icon with all five arms in their gradient, or glowing Neon treatment. At most one special target can be active at a time.
* **Concurrency Cap:** Easy allows at most 15 targets, Medium at most 11, and Hard at most 7, including targets that are visible or animating.
* **Despawn Mechanism:** If unhit within their active window, targets shrink to 0px and reverse their entrance spin counterclockwise over the difficulty's final-shrink window before unmounting from memory.

## **3.3 Release Mechanic (Arm-to-Tip Transition)**

* **Hold Phase (Charge):** When the player presses and holds Fire, the selected arm fills from its outer tip toward its inner tip using the spiral gradient's darkest purple (`#4c1688`). A partial charge finishes filling in the same direction on release. The charged arm and fired tip retain this color in both themes; release contraction, launch, and regeneration animations are unchanged. The main spiral has no glow in Neon mode, at rest or during charging, firing, and regeneration.
* **Aiming Guide:** While charging Fire or Explode, Easy shows each armed trajectory from its tip to the outer rim, Medium shows half that distance, and Hard hides the trajectory. The outer board guide is controlled independently by Show target ring.
* **Release Phase (Morph):** Upon button release, the fully purple arm contracts from its interior root toward its outer tip, leaving approximately the last 15 CSS pixels as the projectile.
* **Inertial Trajectory:** The curved tip launches along a linear vector tangent to the selected arm's position. The difficulty determines its speed, and the current shot direction determines which way it travels.
* **Hub Regeneration:** Immediately following launch, a replacement arm interpolates back into the empty spiral slot.
* **Arm Sequence:** After a shot and its regeneration complete, the next charge uses the next arm. Each arm uses its own charge path, tip, and tangential launch direction. Canceling a charge does not advance the sequence; starting a new game resets it.

## **3.4 Collision & Scoring System**

* **Hit Registration:** Occurs the instant the projectile's bounding box intersects with an active target's hit boundary.
* **Visual Effects:**  
  * The projectile immediately fades to 0% opacity.
  * The target's five solid-colored arms decouple and burst outward from its center point, fading smoothly.
* **Scoring Logic:** Point distribution follows an inverse scale proportional to target size at the time of impact:
  * Smaller target diameter \= Higher score payout (maximum reward at \~0–5px).
  * Larger target diameter \= Lower score payout (baseline reward at \~16–20px).
  * The special full spiral icon target awards 15 base points regardless of size; the current streak multiplier also applies.
* **Streak Multiplier:** Consecutive hits build a streak: the third hit earns 2× points, the sixth earns 3×, and the multiplier stays capped at 3×. The multiplier applies to the hit that reaches each threshold, including the displayed reward and high score. A projectile that leaves the board without hitting resets the streak to 0 and the multiplier to 1×; a target expiring does not. Each Explode projectile is resolved separately; misses in the same frame reset the streak before that frame's hits are counted. The HUD shows the current streak and multiplier near Score, and Game Over shows the best streak for that run. A new run resets both.

## **3.5 Game Timer**

* **Active Clock:** The game runs on a continuous countdown clock starting at 30 seconds.
* **Target Hit Bonus:** Successful collision with any active target immediately adds 2 seconds to the current clock. Multiple hits add 2 seconds each; there is no cap.
* **Miss Penalty:** Each projectile that leaves the board without hitting a target subtracts 1 second. A brief `-1s` indicator appears next to Time (or the combined deduction for simultaneous misses, such as `-5s`); if the penalty ends the game, Game Over also shows the deduction. An expired target or canceled charge does not subtract time. The tutorial is unaffected.

## **3.6 In-Game Power-Ups**

* **Power-Up Counts:** Rotate starts with 15 uses and Explode with 5 per game, shown to the right of their labels. Each successful use decrements that power-up's count by 1; at 0 its button is disabled. Each type independently earns back one use every 10 seconds while below its starting amount, with a line below its button filling from left to right to show progress. The timer starts with the first use and continues across further uses; it resets when that type reaches its cap. Both counts and progress reset when a new game starts.
* **Rotate Power-Up:** Each activation advances the upcoming firing arm to the next arm in sequence, wrapping after the fifth; it consumes one use. During a single-arm charge it changes the arm that will fire. After a shot or during Explode it changes the next single-arm shot without interrupting the current firing animation.
* **Explode Power-Up:** Hold Explode to charge all five arms together from their outer tips inward in the darkest purple. Releasing fires all five tips simultaneously along their own tangential trajectories, using the existing release and regeneration animations. A quick tap finishes the charge before launching. Fire and Explode share the same cooldown and cannot charge concurrently. Canceled input does not fire, consume a use, or count as a power-up use. After Explode, single-arm firing resumes at the arm that was next in sequence. Focused Explode also supports holding and releasing Space or Enter.
* **Reverse Power-Up:** Press R to instantaneously reverse the direction of subsequent shots (toggling between clockwise and counter-clockwise trajectories) without rotating the central spiral or changing shot speed.

# **4\. Player Statistics (Stats) Requirements**

All player telemetry must be stored client-side via Web Storage (`localStorage` / `IndexedDB`) and surfaced through a dedicated Stats screen with a grid of cards displaying:

| Metric Identifier | Description | Data Format |
| :---- | :---- | :---- |
| **High Score** | Lifetime peak score achieved in a single session | Integer |
| **Games Played** | Cumulative total of started game sessions | Integer |
| **Longest Game** | Peak single-session duration survived | Duration (MM:SS) |
| **Highest Streak** | Lifetime peak number of consecutive hits achieved in a single session; saved as soon as it is reached | Integer |
| **Games Without Power-Ups** | Total finished sessions completed without activating Rotate, Explode, or Reverse | Integer |
| **Games by Difficulty** | Distribution of started games categorized by the selected difficulty (Easy, Medium, Hard); historical board-size counts cannot be attributed to a difficulty and are not carried forward | Key-Value Map |
| **Days Since Last Game** | Real-time delta between current date and prior game timestamp | Integer (Days) |

# **5\. Tutorial Requirements**

A lightweight, non-intrusive onboarding module presenting concise instruction:

* **Interactive Basics:** Show the main game's five spiral arms and Fire button, with "Hit Fire 5 times." above the visual. The spiral, outer ring, and targets share the same viewport as the instructions and cannot overlap them. Each completed Fire action advances through the arms; canceled holds do not count. After the fifth action, introduce a stationary target aligned with the next arm and prompt "Fire to hit the target." Hitting it shows the burst feedback and immediately introduces a new target for the next arm, keeping the player in target practice. If the aligned shot misses, a fresh target is introduced for the next arm when that shot leaves the board. The tutorial uses the main game's charging, firing, and hit animations without affecting player statistics. The tutorial has no Play button; players can return to Home to start a game.
* **Tips:** Display the tips below the basics under a "Tips" heading in the same view. The tutorial has no sub-tabs; the More screen retains its own tabs. The tutorial uses the available viewport width with responsive side padding; its interactive board spans the content width and keeps the spiral centered.
* *"The next arm of the spiral has a subtle glow and turns purple when you hold Fire or Space. Release to fire its tip at a target. Each shot advances to the next arm in sequence. Hit targets to add time on the clock to keep playing."*

# **6\. "More" Menu Requirements**

## **6.1 Settings**

* **Theme Selector:** Two-state toggle between:  
  * **Standard Theme:** Clean, high-contrast flat aesthetic against a pure white base.  
  * **Neon Theme:** High-saturation, luminescent visual accents with dark canvas contrast.  
* **Difficulty Modes:** Configurable selector supporting Easy, Medium (default), and Hard balancing profiles. The selected mode applies to the next game and is saved locally.
* **Show Target Ring:** Toggle that shows or hides the dashed outer ring, defaulting to off. It is saved locally and applies immediately, including in the tutorial; it does not change the difficulty's aiming guide or target visibility.

## **6.2 About**

* Architectural layout, typography, and content attribution follow the About tab at [squared.alaug.com](https://squared.alaug.com), within the More screen.

## **6.3 Cross-Promotion ("Games")**

* **Layout:** Match the [Hexa Games tab](https://hexa.alaug.com/#more): a wrapping, left-aligned row of 80px-wide tiles with 72px square icons, 16px icon corner radii, 8px between icon and label, 24px between tiles, and 12px vertical padding. Keep the tile labels and focus outlines in Cirque's theme colors.
* **Squared:** Direct application tile featuring official icon, hyperlinked to [squared.alaug.com](https://squared.alaug.com).  
* **Hexa:** Direct application tile featuring official icon, hyperlinked to [hexa.alaug.com](https://hexa.alaug.com).

# **7\. Non-Functional & Technical Requirements**

* **Performance & Rendering:** Single Page Application (SPA) architecture rendering all dynamic elements via HTML5 Canvas, WebGL, or Hardware-Accelerated SVG/CSS to enforce consistent 60 frames per second (fps).  
* **Viewport Adaptability:** Mobile-first touch optimization supporting dynamic aspect ratios, prevent-zoom gesture locks, and touch-drag cancellations, while preserving input fidelity on desktop pointer devices. No screen scrolls; layouts and spacing adapt to keep content and controls within the viewport.
* **State Persistence:** Local client storage engine handles instantaneous retrieval and mutations for Stats tracking, Theme profile, Difficulty selection, and Show target ring without network dependencies.
* **Apple Touch Icon:** The home-screen icon uses the neon spiral artwork on a solid dark background in an opaque 180x180 PNG, published as `apple-touch-icon.png` and linked from the page head. The artwork is scaled to 120% of its original size within that canvas. The source SVG keeps only the central spiral and its own glow, without the surrounding tile or background glow.
* **Progressive Web App:** `manifest.webmanifest` enables installation as a standalone app with 192px and 512px PNG icons derived from the Apple touch icon. Serve the site over HTTPS (or localhost for development); opening `index.html` directly still supports the game, but not installation or offline caching. In supporting browsers, use the browser's Install app command; on iOS, use Safari's Share > Add to Home Screen.
* **Offline & Updates:** After the first online visit finishes installing the service worker, the game, both themes, tutorial, settings, and statistics work offline, including reloads and hash links. External Games links and their icons still require a connection. The app shell is served from a versioned cache; bump the cache version in `sw.js` whenever a cached file changes. New versions activate after all existing Cirque tabs/windows close, preserving active games. Activation removes only older Cirque caches within the same deployment scope.

# **8\. Open Items & Design Assets Needed**

- [ ] **Layout Specification:** Receive and link the official game board reference image asset into the project repository.  
- [x] **Point-Scaling Matrix:** Targets grow to a maximum **radius** of 20 CSS pixels. Score 10 points at diameters up to 5px, 1 point at 20px and above, and round `10 - 9 * (diameter - 5) / 15` to the nearest integer in between.
- [ ] **Difficulty Tuning Parameters:** Playtest the initial values below before finalizing.

| Difficulty | Projectile speed (orbit radii/s) | Spawn interval (s) | Lifetime (s) | Final shrink (s) | Aiming guide | Target cap |
| :---- | ----: | ----: | ----: | ----: | :---- | ----: |
| Easy | 2.66 | 0.84 | 12 | 3 | Full line | 15 |
| Medium (default) | 2.95 | 0.78 | 9 | 2 | Half line | 11 |
| Hard | 3.33 | 0.69 | 6 | 1.2 | Hidden | 7 |

Open [Cirque](../index.html) directly in a modern browser or serve the repository root as a static site. Hold Fire or Space to aim, then release to fire. Hold Explode and release to fire all five arms together. Tap Rotate to skip to the next firing arm; it has 15 uses per game, while Explode has five. Press R to switch shot direction. The back arrow ends the game. Statistics group games by difficulty: Easy, Medium, and Hard.

