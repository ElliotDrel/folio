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

When the reader has to decide something, make the options tappable. Folio adds the tap, keyboard and highlight behavior, and a bar that copies the answers as text for the reader to paste back to you.

- \`data-folio-choice="Question?"\` goes on the container and \`data-folio-option="A"\` on each option.
- \`data-folio-label="Sidebar"\` sets the short name used in the reply. Add it whenever an option holds more than a few words.
- \`data-folio-multiple\` on the container allows several picks. \`<textarea data-folio-note>\` adds a note, inside a question or for the whole page.
- Show the question as visible text too. Say which option you recommend and why.

The reply reads \`1. Which layout? B: Sidebar\`.

## Files and limits

- Write one HTML file with its CSS, scripts and data inside. Add separate files only for images, and link them with relative paths.
- Scripts, styles and fonts load from \`cdn.jsdelivr.net\`, \`unpkg.com\`, \`cdnjs.cloudflare.com\`, \`esm.sh\`, \`cdn.tailwindcss.com\`, \`fonts.googleapis.com\` and \`fonts.gstatic.com\`. Images load from any \`https\` address. Other outside content is blocked, so put the data in the page.
- Pages run in a sandbox. \`localStorage\`, cookies and form posts do not work. Keep state in memory.
- Search and other agents read the HTML, not what a script draws. Put the headline, the answer and a one-sentence description of each visual in the HTML, for example in a \`<figcaption>\`.
- Any page may be shared later. Leave out passwords, keys, private contact details and paths on the owner's computer.

## Before you publish

Open the page at 390 px and 1280 px, in dark and light, if you have a browser. Check that the answer is on the first screen, nothing is cut off and every control works. Fix the warnings Folio returns.

## Starter

\`\`\`html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Use a sidebar for the reports page</title>
<meta name="description" content="A sidebar gets people to a report in one tap instead of three.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Albert+Sans:wght@400;600&family=Bricolage+Grotesque:wght@700;800&display=swap">
<style>
:root { --bg: oklch(.985 .005 80); --surface: oklch(.97 .005 80); --text: oklch(.15 .01 80); --muted: oklch(.45 .01 80); --accent: oklch(.57 .22 25); --rule: oklch(.15 .01 80 / .15); }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 1.0625rem/1.6 "Albert Sans", system-ui, sans-serif; }
main { max-width: 1000px; margin: auto; padding: clamp(40px, 8vw, 96px) 24px; }
h1, h2 { font-family: "Bricolage Grotesque", system-ui, sans-serif; text-wrap: balance; }
h1 { max-width: 16ch; margin: 0 0 24px; font-size: clamp(2.5rem, 7vw, 4.5rem); font-weight: 800; line-height: 1; letter-spacing: -.03em; }
h2 { margin: 64px 0 12px; font-size: clamp(1.5rem, 3vw, 2rem); line-height: 1.15; letter-spacing: -.02em; }
p { max-width: 65ch; margin: 0 0 16px; }
.lead { font-size: 1.25rem; line-height: 1.5; }
.muted { color: var(--muted); }
.scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { min-width: 96px; padding: 12px 16px 12px 0; border-bottom: 1px solid var(--rule); text-align: left; }
.options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 16px; }
.option { padding: 20px; background: var(--surface); border: 1px solid var(--rule); }
.option p { margin: 4px 0 0; }
textarea { width: 100%; min-height: 88px; margin-top: 16px; padding: 12px; border: 1px solid var(--muted); border-radius: 0; background: #fff; font: inherit; }
</style>
</head>
<body>
<main>
  <h1>Use a sidebar for reports</h1>
  <p class="lead">It gets people to a report in one tap instead of three. It takes two days to build and changes no data.</p>

  <h2>One tap beats three</h2>
  <div class="scroll" tabindex="0" role="region" aria-label="Layouts compared">
    <table>
      <tr><th>Layout</th><th>Taps to a report</th><th>Days to build</th></tr>
      <tr><td>Top tabs</td><td>3</td><td>1</td></tr>
      <tr><td><strong>Sidebar</strong></td><td>1</td><td>2</td></tr>
    </table>
  </div>

  <h2>Which layout?</h2>
  <p class="muted">I recommend B. The extra day pays off once there are more than five reports.</p>
  <div class="options" data-folio-choice="Which layout?">
    <div class="option" data-folio-option="A" data-folio-label="Top tabs"><strong>A. Top tabs</strong><p>Quick to build. Runs out of room after five reports.</p></div>
    <div class="option" data-folio-option="B" data-folio-label="Sidebar"><strong>B. Sidebar</strong><p>Every report is one tap away. Folds into a menu on phones.</p></div>
  </div>
  <textarea data-folio-note aria-label="Anything to add?" placeholder="Anything to add? (optional)"></textarea>
</main>
</body>
</html>
\`\`\`
`;
