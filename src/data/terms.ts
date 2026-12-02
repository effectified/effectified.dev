// Effect's vocabulary as the page writes it: each concept with its own colour, the same wherever it appears (in a
// sentence, a card, a niche of light), and a line that says what it is. Copy marks a term with backticks (see
// src/components/Prose.astro); the colour comes from what the term is, never from where it sits.

/** The concepts that get a colour. */
export type TermKind = "effect" | "layer" | "stream" | "scope" | "error" | "schema" | "fiber" | "service";

/** A concept's colour (`#rrggbb`: CSS reads it, and so does the contract's light) and what it is, in one line. */
export interface TermStyle {
	readonly color: string;
	readonly means: string;
}

export const TERMS = {
	effect: { color: "#7dd3fc", means: "A program that may fail or need services: its success, errors and needs are in its type." },
	layer: { color: "#fcd34d", means: "How a service is built: provided once, shared, and torn down with the program." },
	stream: { color: "#5eead4", means: "Many values over time, pulled at your pace, with the same typed errors." },
	scope: { color: "#f9a8d4", means: "Where a resource lives: whatever is opened in it is closed when it ends." },
	error: { color: "#fca5a5", means: "A failure with a name: a tagged class in the type, handled with catchTag." },
	schema: { color: "#bef264", means: "A type that also validates, decodes and encodes at the edges." },
	fiber: { color: "#fdba74", means: "A running Effect: interrupt it and what it started stops." },
	service: { color: "#a5b4fc", means: "A dependency named in the type and provided from outside: real, or a test double." },
} as const satisfies Record<TermKind, TermStyle>;

// Which concept a written term belongs to, first match wins: errors before Schema, so Schema.TaggedError reads as an
// error; services by their suffix or the name of a well-known one.
const RULES: ReadonlyArray<readonly [RegExp, TermKind]> = [
	[/TaggedError|Error\b|catchTag|^NoSuch|NotFound$/, "error"],
	[/^Layer\b|\.layer\b|^Layers?$/, "layer"],
	[/^Stream\b|^Streams?$/, "stream"],
	[/^Scope\b|scoped/, "scope"],
	[/^Schema\b/, "schema"],
	[/^Fiber\b|^fiber$|interrupt/, "fiber"],
	[/^(Context|Mail|Models)\b|Mail$|Service$|^services?$/, "service"],
	[/^Effects?\b/, "effect"],
];

/** The concept a term written in copy belongs to, if it is one; undefined leaves it plain code. */
export function termOf(text: string): TermKind | undefined {
	return RULES.find(([pattern]) => pattern.test(text))?.[1];
}
