// Added to every Folio page. Messages follow BridgeToParent and ParentToBridge in shared/types.ts.
(() => {
	const doc = document;
	const root = doc.documentElement;
	const parent = window.parent === window ? null : window.parent;
	// Small previews on the homepage stay at their top. Browsers let these calls scroll the page around
	// the frame too, so an animated page would drag the whole homepage along.
	if (parent && window.name === "folio-preview") {
		const { focus } = HTMLElement.prototype;
		Element.prototype.scrollIntoView = () => {};
		HTMLElement.prototype.focus = function (options) {
			focus.call(this, { ...options, preventScroll: true });
		};
	}
	// In the owner's viewer, Folio shows the answers and files them as a comment. Visitors of a shared
	// page cannot comment, so there, and in a page opened on its own, a bar in the page copies them.
	const inViewer = parent !== null && location.pathname.startsWith("/p/");
	// The page must keep working whatever happens here.
	const safe =
		(fn) =>
		(...args) => {
			try {
				return fn(...args);
			} catch {}
		};
	const on = (target, type, fn) => target.addEventListener(type, safe(fn), { capture: true, passive: false });
	const post = safe((message) => parent?.postMessage(message, "*"));
	const debounce = (fn, ms) => {
		let timer;
		return () => {
			clearTimeout(timer);
			timer = setTimeout(safe(fn), ms);
		};
	};

	const throttle = (fn, ms) => {
		let waiting = false;
		return () => {
			if (waiting) return;
			waiting = true;
			setTimeout(() => {
				waiting = false;
				safe(fn)();
			}, ms);
		};
	};

	const watchReader = () => {
		let last = "";
		let dragging = false;
		const report = (text, rect) => {
			const now = text && JSON.stringify([text, rect]);
			if (now !== last) post({ folio: "selection", text, rect });
			last = now;
		};
		const sendSelection = debounce(() => {
			if (dragging) return;
			const selection = getSelection();
			// A selection inside a text box counts as collapsed. It is the reader's own text.
			const text = selection.isCollapsed ? "" : String(selection).trim().slice(0, 1000);
			if (!text) return report("", null);
			const { x, y, width, height } = selection.getRangeAt(0).getBoundingClientRect();
			report(text, { x, y, width, height });
		}, 200);
		on(doc, "selectionchange", sendSelection);
		// Wait for the end of a drag, or the button would get in its way.
		on(doc, "pointerdown", (e) => {
			dragging = e.pointerType === "mouse" && e.button === 0;
		});
		for (const type of ["pointerup", "pointercancel"])
			on(doc, type, () => {
				dragging = false;
				if (type === "pointerup") post({ folio: "press" });
				sendSelection();
			});
		// The button hides while the text moves and comes back when it rests.
		const moved = () => {
			report("", null);
			sendSelection();
		};
		on(window, "resize", moved);

		const sendScroll = throttle(() => post({ folio: "scroll", y: Math.round(scrollY) }), 150);
		on(window, "scroll", () => {
			sendScroll();
			moved();
		});

		// Follow the target while the page grows, until it settles or the reader takes over.
		let restoring;
		const stop = () => clearInterval(restoring);
		for (const type of ["wheel", "touchstart", "pointerdown", "keydown"])
			window.addEventListener(type, stop, { capture: true, passive: true });
		on(window, "message", ({ source, data }) => {
			if (source !== parent || data?.folio !== "restore-scroll" || !Number.isFinite(data.y)) return;
			let height = 0;
			let still = 0;
			let ticks = 0;
			stop();
			restoring = setInterval(() => {
				still = root.scrollHeight === height && doc.readyState === "complete" ? still + 1 : 0;
				height = root.scrollHeight;
				if (Math.abs(scrollY - data.y) > 1) scrollTo({ top: data.y, behavior: "instant" });
				if (still > 3 || ++ticks > 60) stop();
			}, 100);
		});
	};

	const GROUP = "[data-folio-choice]";
	const OPTION = "[data-folio-option]";
	const NOTE = "textarea[data-folio-note]";
	const all = (selector, within = doc) => [...within.querySelectorAll(selector)];
	const optionsOf = (group) => all(OPTION, group).filter((o) => o.closest(GROUP) === group);
	const isPicked = (o) => o.ariaChecked === "true";
	const isMultiple = (group) => group.hasAttribute("data-folio-multiple");
	const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
	let updateBar;

	const written = (note) => note.value.trim() !== "";

	// Tells Folio about answers the reader gave, so it can offer to send them and a new version waits.
	let touched = false;
	let sent = "";
	const sendAnswers = () => {
		if (!inViewer || !touched) return;
		const text = all(OPTION).some(isPicked) || all(NOTE).some(written) ? reply() : "";
		if (text !== sent) post({ folio: "answers", text });
		sent = text;
	};
	const answered = () => {
		touched = true;
		setup();
	};

	const setup = () => {
		const groups = all(GROUP);
		const notes = all(NOTE);
		if (!groups.length && !notes.length) return sendAnswers();
		if (groups.length && !doc.getElementById("folio-choices")) {
			const style = doc.createElement("style");
			style.id = "folio-choices";
			style.textContent = `${OPTION}{cursor:pointer}${OPTION}[aria-checked=true]{outline:3px solid oklch(.57 .22 25);outline-offset:-1px}${OPTION}:focus-visible{outline:3px solid;outline-offset:3px}`;
			doc.head.append(style);
		}
		for (const group of groups) {
			const options = optionsOf(group);
			const multiple = isMultiple(group);
			group.role = multiple ? "group" : "radiogroup";
			group.ariaLabel ||= group.dataset.folioChoice;
			const tabStop = options.find(isPicked) || options[0];
			for (const o of options) {
				o.role = multiple ? "checkbox" : "radio";
				o.ariaChecked = isPicked(o);
				o.tabIndex = multiple || o === tabStop ? 0 : -1;
			}
		}
		sendAnswers();
		if (inViewer) return;
		const done = groups.filter((g) => optionsOf(g).some(isPicked)).length;
		if (done || notes.some(written)) updateBar ||= makeBar();
		updateBar?.(groups.length ? `${done} of ${groups.length} chosen` : "Your reply");
	};

	const pick = (option) => {
		const group = option.closest(GROUP);
		if (!group) return;
		if (isMultiple(group)) option.ariaChecked = !isPicked(option);
		else for (const o of optionsOf(group)) o.ariaChecked = o === option;
		answered();
	};

	const describe = ({ dataset, textContent }) => {
		const key = clean(dataset.folioOption);
		const label = clean(dataset.folioLabel || textContent).slice(0, 80);
		return key && label !== key ? `${key}: ${label}` : label;
	};
	const nameOf = (note) => {
		const label = note.labels?.[0]?.cloneNode(true);
		// A label can wrap its text box, and what is typed there is not part of the name.
		for (const box of label?.querySelectorAll("textarea") ?? []) box.remove();
		const name = clean(note.ariaLabel) || clean(label?.textContent) || "Note";
		return name.slice(0, 200) + (/[.:?!]$/.test(name) ? "" : ":");
	};
	const linesOf = (notes) => notes.filter(written).map((n) => `${nameOf(n)} ${n.value.trim()}`);
	const reply = () =>
		[
			...all(GROUP).flatMap((group, i) => {
				const picks = optionsOf(group).filter(isPicked).map(describe).join(", ");
				return [`${i + 1}. ${clean(group.dataset.folioChoice)} ${picks || "No answer"}`, ...linesOf(all(NOTE, group))];
			}),
			...linesOf(all(NOTE).filter((n) => !n.closest(GROUP))),
		].join("\n");

	const makeBar = () => {
		// The host sits after the body, so the bar never covers the end of the page.
		const host = doc.createElement("folio-bar");
		host.style.cssText = "all:initial!important;display:block!important;height:80px!important";
		const shadow = host.attachShadow({ mode: "closed" });
		shadow.innerHTML = `<style>
div{position:fixed;z-index:2147483647;bottom:calc(12px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);display:flex;flex-wrap:wrap;align-items:center;gap:4px 20px;padding:4px 4px 4px 20px;background:oklch(.15 .01 80);color:#fff;outline:1px solid oklch(.6 .01 80);font:500 15px/1.4 "Albert Sans",system-ui,sans-serif}
button{all:unset;box-sizing:border-box;min-height:44px;width:124px;text-align:center;cursor:pointer;background:oklch(.57 .22 25);font-weight:600}
button:focus-visible{outline:2px solid;outline-offset:-5px}
textarea{flex:1 1 100%;min-width:0;height:120px;margin:0 16px 12px 0;font-size:16px;background:#fff;color:#000}
[hidden]{display:none}@media print{div{display:none}}
</style><div><span role="status"></span><button type="button">Copy reply</button><textarea readonly hidden aria-label="Your reply"></textarea></div>`;
		const [status, button, box] = shadow.querySelector("div").children;
		let shown;
		const show = (count) => {
			const text = reply();
			if (text === shown) return;
			shown = text;
			status.textContent = count;
			button.textContent = "Copy reply";
			box.hidden = true;
		};
		on(button, "click", async () => {
			const text = reply();
			post({ folio: "copy", text });
			try {
				await navigator.clipboard.writeText(text);
				button.textContent = "Copied";
			} catch {
				// Never claim a copy that may not have happened. Hand over the text instead.
				button.textContent = "Copy reply";
				status.textContent = "Copy this reply:";
				box.value = text;
				box.hidden = false;
				box.select();
			}
		});
		root.append(host);
		return show;
	};

	on(doc, "click", (e) => {
		const option = e.target.closest(OPTION);
		if (!option) return;
		// Links and fields inside an option keep their own behaviour. Selecting its text is not a pick.
		const control = e.target.closest("a,button,input,select,textarea,summary");
		if (control && control !== option && option.contains(control)) return;
		const selection = getSelection();
		if (!selection.isCollapsed && option.contains(selection.anchorNode)) return;
		if (control === option) e.preventDefault();
		pick(option);
	});
	on(doc, "keydown", (e) => {
		const option = e.target;
		const group = option.matches(OPTION) && option.closest(GROUP);
		if (!group || e.ctrlKey || e.metaKey || e.altKey) return;
		const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
		if (e.key === " " || e.key === "Enter") pick(option);
		else if (move && !isMultiple(group)) {
			const options = optionsOf(group);
			const next = options.at((options.indexOf(option) + move) % options.length);
			pick(next);
			next.focus();
		} else return;
		e.preventDefault();
	});
	on(doc, "input", (e) => e.target.matches(NOTE) && answered());

	const start = safe(() => {
		if (parent) watchReader();
		post({ folio: "ready" });
		setup();
		// Pages that draw themselves with scripts add their choices later.
		new MutationObserver(throttle(setup, 200)).observe(root, { childList: true, subtree: true });
	});
	if (doc.readyState === "loading") on(doc, "DOMContentLoaded", start);
	else start();
})();
