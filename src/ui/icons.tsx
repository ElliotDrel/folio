const paths = {
	back: "M10 3 5 8l5 5M5 8h9",
	comment: "M2.5 3h11v8H7l-3 2.5V11H2.5z",
	share: "M8 10V2M5 4.5 8 1.5l3 3M3 8v6h10V8",
	more: "M3 8h.01M8 8h.01M13 8h.01",
	close: "m3.5 3.5 9 9m0-9-9 9",
	down: "m4 6 4 4 4-4",
	pin: "M5 2h6M6 2v5l-2 2.5h8L10 7V2M8 9.5V14",
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth={name === "more" ? 2.5 : 1.5}
			strokeLinecap={name === "more" ? "round" : "square"}
			aria-hidden="true"
			className="flex-none"
		>
			<path d={paths[name]} />
		</svg>
	);
}
