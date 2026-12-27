/** Markdown served by get_design_guide. The owner approved the approach: shared rules, free look, dark by default. */
export const DESIGN_GUIDE = `# Folio design guide

Read this before you write a page. The reader has one page, often on a phone, and wants to know what you found or what to decide.

## Show it, then say it

Build the page around a large picture the reader can play with. Words support the picture. If a paragraph describes something you could draw, draw it and cut the paragraph.

- Make the main visual big: the full width of a phone, and most of the first screen on desktop. One great visual beats five small ones.
- Let the reader move it. Drag, slide, tap, zoom, rotate, scrub through time, or change a number and watch the result. The interaction should answer a question, such as "what if we wait a year?"
- Animate what changes: how something flows, grows, compares or happens in order. Motion that explains nothing is decoration.
- Be inventive. Try a map to explore, a machine to take apart, a scene to scroll through, a simulation or a small game before you settle for a bar chart or a table. SVG, canvas, CSS and Three.js all work.
- Draw real things: the actual layout, route, room, data or screen. Skip stock photos and pictures that only fill space.
- It has to make sense before anyone touches it. Start on the most useful state, show that it moves, and label the parts directly.
- Make it work with a finger and a keyboard as well as a mouse. Never trap the page's scroll. Under \`prefers-reduced-motion\`, show the finished state without the motion.

## Words

- Put the answer or the decision first. The headline, one or two sentences and the picture should be enough for someone who reads nothing else.
- Aim for under 150 visible words. Use captions and labels before paragraphs, and three lines at most in a paragraph. Go longer only when the words are the point, such as a letter or a contract.
- Put evidence, sources and detail in \`<details>\` at the end.
- Write short, direct sentences with real names, numbers and dates. Use headings that say the point: "Sidebar is faster to scan", not "Analysis".
- Give the page a specific \`<title>\` and a one-sentence \`<meta name="description">\`. They become the preview when the link is sent.

## Layout

- Design for a phone at 390 px first, then check 1280 px. On a phone nothing scrolls sideways except inside its own box. On desktop, use the width for comparisons and keep text to about 70 characters a line.
- Body text is 16px or more. Labels and captions are 14px where possible and never under 12px, including text inside charts and SVGs.
- Give buttons and options at least 44px of height.
- Put a wide table in \`<div class="scroll" tabindex="0">\`, or redraw it as a list on phones. Redraw a wide diagram top to bottom on phones if shrinking makes its text too small.

## Look

Pick a look that suits the topic. A trip plan, a code review and a birthday page should not look alike. Use elliotdrel.com's style, shown in the starter, when the topic suggests nothing better or the owner asks for it.

- Follow the device: dark when it is dark, light when it is light. Design the dark version first, because that is the one the owner sees. Set \`color-scheme: dark light\`, make the dark colors the base, and put the light ones in \`@media (prefers-color-scheme: light)\`.
- Check both. Text needs a contrast of 4.5:1 in each. Charts, diagrams, code and form fields change with the page, and images with a white background get a frame or a dark version.
- Commit to one idea: one type pairing, one main color and one thing people will remember. Skip the usual generated look of purple gradients, rows of identical cards and emoji as icons.
- Give the headline and the main point the most room. Group with space before you reach for boxes.

## Choices

When the owner has to decide something, make the options tappable. Folio adds the tap, keyboard and highlight behavior, and sends the answers to you as a comment on the page. Tell the owner to answer there, then call \`get_page\` to read it. On a shared page, visitors copy their answers instead.

- \`data-folio-choice="Question?"\` goes on the container and \`data-folio-option="A"\` on each option.
- \`data-folio-label="Sidebar"\` sets the short name used in the reply. Add it whenever an option holds more than a few words.
- \`data-folio-multiple\` on the container allows several picks. \`<textarea data-folio-note aria-label="What should change?">\` adds a text box, inside a question or on its own. What is typed there also becomes a comment.
- Show the question as visible text too. Say which option you recommend and why.

The reply reads \`1. Which layout? B: Sidebar\`.

## Files and limits

- Write one HTML file with its CSS, scripts and data inside. Add separate files only for images, and link them with relative paths.
- Scripts, styles and fonts load from \`cdn.jsdelivr.net\`, \`unpkg.com\`, \`cdnjs.cloudflare.com\`, \`esm.sh\`, \`cdn.tailwindcss.com\`, \`fonts.googleapis.com\` and \`fonts.gstatic.com\`. Images load from any \`https\` address. Other outside content is blocked, so put the data in the page.
- Pages run in a sandbox. \`localStorage\`, cookies and form posts do not work. Keep state in memory.
- Search and other agents read the HTML, not what a script draws. Put the headline, the answer and a one-sentence description of each visual in the HTML, for example in a \`<figcaption>\`.
- Any page may be shared later. Leave out passwords, keys, private contact details and paths on the owner's computer.

## Before you publish

Call \`see_page\` after you upload. It shows the page on a desktop and a phone, in dark and light. Check that the answer is on the first screen, nothing is cut off and every control works. Fix what is wrong, and the warnings Folio returns, then look again.

## Starter

\`\`\`html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>Use a sidebar for the reports page</title>
<meta name="description" content="Top tabs run out of room after five reports. A sidebar shows all twelve.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Albert+Sans:wght@400;600&family=Bricolage+Grotesque:wght@800&display=swap">
<style>
/* The look. Change these to restyle the page. */
:root {
  color-scheme: dark light;
  --bg: oklch(.17 .008 70); --surface: oklch(.21 .009 70); --text: oklch(.95 .01 80); --muted: oklch(.74 .012 80); --accent: oklch(.67 .2 27);
  --heading: "Bricolage Grotesque", system-ui, sans-serif; --body: "Albert Sans", system-ui, sans-serif;
}
@media (prefers-color-scheme: light) {
  :root { --bg: oklch(.985 .005 80); --surface: oklch(.97 .005 80); --text: oklch(.15 .01 80); --muted: oklch(.45 .01 80); --accent: oklch(.57 .22 25); }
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
