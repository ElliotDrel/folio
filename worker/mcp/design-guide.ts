/** Markdown served by get_design_guide. The owner approved the approach: shared rules, free look, dark, as short as possible. */
export const DESIGN_GUIDE = `# Folio design guide

Build the page around one big picture the reader can play with, and use few words. The rest is up to you.

- **Show it.** If you can draw it, draw it and cut the paragraph. Make it large, and let the reader drag, tap, zoom or change something. Animate what changes. Be inventive: a map, a machine, a scene, a simulation or a small game before a chart or a table.
- **Few words.** Put the answer or the decision in the headline. Add a sentence or two, and fold the detail into \`<details>\`.
- **Dark.** Make pages dark, unless the owner asks for something else. Pick a look that suits the topic. No two topics should look alike.
- **Phone too.** The owner often reads on a phone. Everything has to fit, be readable and work with a finger.

## Questions for the owner

Mark up a question like this, and Folio sends the answer to you as a comment. Say which option you recommend. Read the answer with \`get_page\`.

- \`data-folio-choice="Which layout?"\` on the container and \`data-folio-option="A"\` on each option. Add \`data-folio-label="Sidebar"\` for a short name, and \`data-folio-multiple\` on the container to allow several picks.
- \`<textarea data-folio-note aria-label="What should change?">\` for a text box.

## What works

- One HTML file with everything inside. Images can be separate files with relative paths, or any \`https\` address.
- Scripts, styles and fonts load only from \`cdn.jsdelivr.net\`, \`unpkg.com\`, \`cdnjs.cloudflare.com\`, \`esm.sh\`, \`cdn.tailwindcss.com\`, \`fonts.googleapis.com\` and \`fonts.gstatic.com\`. Requests to anywhere else are blocked, so put the data in the page.
- \`localStorage\`, cookies and form posts do not work.
- Search reads the HTML, not what a script draws. Put the headline, the answer and a \`<title>\` and \`<meta name="description">\` in it.
- Any page may be shared later, so leave out passwords, private contact details and paths on the owner's computer.

After you upload, call \`see_page\` and fix what looks wrong.

## Example

Copy what helps. It does not have to look like this.

\`\`\`html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>Use a sidebar for the reports page</title>
<meta name="description" content="Top tabs run out of room after five reports. A sidebar shows all twelve.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Albert+Sans:wght@400;600&family=Bricolage+Grotesque:wght@800&display=swap">
<style>
/* The look. Change these to restyle the page. */
:root {
  color-scheme: dark;
  --bg: oklch(.17 .008 70); --surface: oklch(.21 .009 70); --text: oklch(.95 .01 80); --muted: oklch(.74 .012 80); --accent: oklch(.67 .2 27);
  --heading: "Bricolage Grotesque", system-ui, sans-serif; --body: "Albert Sans", system-ui, sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 1.0625rem/1.5 var(--body); }
main { max-width: 1100px; margin: auto; padding: clamp(24px, 5vw, 64px) 24px; }
h1, h2 { margin: 0 0 24px; font-family: var(--heading); font-weight: 800; line-height: 1; letter-spacing: -.03em; text-wrap: balance; }
h1 { font-size: clamp(2.25rem, 7vw, 4.5rem); }
h2 { margin-top: 64px; font-size: clamp(1.5rem, 3vw, 2rem); }

/* The picture. pan-y keeps the page scrolling when a finger moves up or down. */
figure { margin: 0; }
#picture { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 16px 40px; cursor: ew-resize; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
svg { display: block; width: 100%; }
svg text { fill: var(--text); font: 600 14px var(--body); }
svg rect { fill: var(--surface); stroke: var(--muted); }
svg path { stroke: var(--muted); stroke-width: 28; opacity: .35; }
svg .item { transition: transform .5s cubic-bezier(.3, 1.4, .6, 1), opacity .2s; }
svg .item rect { fill: var(--text); stroke: var(--surface); }
svg .item text { fill: var(--bg); text-anchor: middle; }
svg .lost rect { fill: var(--accent); }
input { display: block; width: 100%; height: 44px; margin: 8px 0 0; accent-color: var(--accent); cursor: ew-resize; }
output { display: block; font-size: 1.25rem; font-weight: 600; }
figcaption, .muted { color: var(--muted); }

/* The choice. */
.options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 16px; }
.option { padding: 20px; background: var(--surface); border: 1px solid var(--muted); }
textarea { width: 100%; min-height: 88px; margin-top: 16px; padding: 12px; border: 1px solid var(--muted); border-radius: 0; background: var(--surface); color: inherit; font: inherit; }
textarea::placeholder { color: var(--muted); opacity: 1; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) { svg .item { transition: none; } }
</style>
</head>
<body>
<main>
  <h1>Tabs drop reports. A sidebar keeps them.</h1>
  <figure>
    <div id="picture">
      <svg viewBox="0 0 362 242" aria-hidden="true"><text x="1" y="15">Top tabs</text><rect x="1" y="25" width="360" height="216"/><path d="M155 240v-60m44 60v-90m44 90v-75m44 75v-120m44 120v-140"/><g id="tabs"></g></svg>
      <svg viewBox="0 0 362 242" aria-hidden="true"><text x="1" y="15">Sidebar</text><rect x="1" y="25" width="360" height="216"/><path d="M155 240v-60m44 60v-90m44 90v-75m44 75v-120m44 120v-140"/><g id="sidebar"></g></svg>
    </div>
    <input id="slider" type="range" min="1" max="12" value="9" aria-label="Number of reports">
    <output id="result" for="slider">9 reports. Tabs lose 4.</output>
    <figcaption>Drag the picture to add reports. Only five tabs fit, so the rest fall out of reach. The sidebar has room for all twelve.</figcaption>
  </figure>
  <h2>Which layout?</h2>
  <p class="muted">I recommend B. It takes one more day.</p>
  <div class="options" data-folio-choice="Which layout?">
    <div class="option" data-folio-option="A" data-folio-label="Top tabs"><strong>A. Top tabs</strong><br>One day to build.</div>
    <div class="option" data-folio-option="B" data-folio-label="Sidebar"><strong>B. Sidebar</strong><br>Two days to build.</div>
  </div>
  <textarea data-folio-note aria-label="Anything to add?" placeholder="Anything to add?"></textarea>
</main>
<script>
const [picture, tabs, sidebar, slider, result] = ["picture", "tabs", "sidebar", "slider", "result"].map((id) => document.getElementById(id));
const FIT = 5; // tabs that fit across the window

// Draw every report once, then only move them.
for (const [group, width, height] of [[tabs, 64, 30], [sidebar, 110, 18]])
  for (let i = 0; i < slider.max; i++)
    group.innerHTML += \`<g class="item"><rect width="\${width}" height="\${height}"/><text x="\${width / 2}" y="\${height / 2 + 5}">\${i + 1}</text></g>\`;

function draw() {
  const count = Number(slider.value);
  const place = (item, i, x, y, turn = 0) => {
    item.style.opacity = i < count ? 1 : 0;
    item.style.transform = \`translate(\${x}px, \${i < count ? y : y - 40}px) rotate(\${turn}deg)\`;
  };
  [...tabs.children].forEach((item, i) => {
    const lost = i >= FIT && i < count;
    item.classList.toggle("lost", lost);
    if (lost) place(item, i, 20 + (i - FIT) * 40, i % 2 ? 190 : 150, i % 2 ? 9 : -12);
    else place(item, i, 9 + Math.min(i, FIT) * 70, 33);
  });
  [...sidebar.children].forEach((item, i) => place(item, i, 1, 25 + i * 18));
  result.value = \`\${count} report\${count > 1 ? "s" : ""}. Tabs lose \${Math.max(0, count - FIT) || "none"}.\`;
}
// Drag anywhere on the picture. The slider gives the same control to a keyboard.
let from;
picture.onpointerdown = (e) => {
  from = { x: e.clientX, value: Number(slider.value) };
  picture.setPointerCapture(e.pointerId);
};
picture.onpointermove = (e) => {
  if (!picture.hasPointerCapture(e.pointerId)) return;
  slider.value = from.value + (e.clientX - from.x) / 25;
  draw();
};
slider.oninput = draw;
// Play once: count up to the starting value, and stop as soon as the reader takes over.
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const end = Number(slider.value);
  slider.value = 3;
  const timer = setInterval(() => { slider.value++; draw(); if (slider.value >= end) clearInterval(timer); }, 140);
  for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => clearInterval(timer), { capture: true });
}
draw();
</script>
</body>
</html>
\`\`\`
`;
