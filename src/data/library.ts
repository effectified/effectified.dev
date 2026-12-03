// Every Effectified package as one list, the way the page shows them together: the packages of each family (Pi) and
// the engine's facades, each with the npm packages it wraps. Links to other packages go to npmx.dev.

import { FAMILIES, type Family, type Kind, sourceUrl } from "./catalog";
import type { Facade } from "./packages";

/** One Effectified package. */
export interface Entry {
	/** The name after `@effectified/`. */
	readonly name: string;
	/** Its page: a facade's page on this site, a family package's source on GitHub. */
	readonly href: string;
	readonly kind: Kind;
	/** `ui`: native to Effect UI (web components, mounts). */
	readonly surface: "runtime" | "ui";
	/** The family it belongs to, for families' packages. */
	readonly family: string | undefined;
	/** The npm packages it wraps or builds on. */
	readonly wraps: ReadonlyArray<string>;
	/** Not released, like the private upstream package it wraps, which is not on npm either. */
	readonly private: boolean;
	readonly summary: string;
	/** A facade's wrapped library's npm downloads last week, when npm answered. */
	readonly weekly: number | undefined;
	/** Behaviour tests run against the real library, when known. */
	readonly tests: number | undefined;
}

/** A family's packages as entries; `downloads` holds the weekly downloads of the upstream packages they wrap. */
export function familyEntries(family: Family, downloads: ReadonlyMap<string, number>): ReadonlyArray<Entry> {
	return family.packages.map((pkg) => {
		const wraps = pkg.wraps.map((wrap) => `${family.upstream.scope}/${wrap}`);
		const [primary] = wraps;
		return {
			name: pkg.name,
			href: sourceUrl(family, pkg),
			kind: pkg.kind,
			surface: "runtime",
			family: family.id,
			wraps,
			private: pkg.private === true,
			summary: pkg.summary,
			// Only a facade wraps its library; a plugin builds on others, whose downloads say nothing about it.
			weekly: pkg.kind === "facade" && primary !== undefined ? downloads.get(primary) : undefined,
			tests: undefined,
		};
	});
}

// What each wrapped library is, for people who don't know it by name. A facade's generated tagline says what is
// notable about the facade (a builder that is also a stream), which only reads well after this.
const LIBRARIES: Readonly<Record<string, string>> = {
	sharp: "Image resizing and conversion.",
	nodemailer: "Email from Node.",
	motion: "Web animations.",
	"puppeteer-core": "Headless Chrome, driven from code.",
	"@codemirror/view": "The CodeMirror code editor.",
	"chart.js": "Charts on a canvas.",
	bullmq: "Job queues on Redis.",
	"simple-git": "Git commands from Node.",
	"maplibre-gl": "Interactive vector maps.",
	"@xterm/xterm": "A terminal in the browser.",
	"media-chrome": "Video player controls.",
	"emoji-picker-element": "An emoji picker.",
	"@awesome.me/webawesome": "Web Awesome's components.",
	"@material/web": "Material Design's components.",
	"@fluentui/web-components": "Fluent UI's components.",
};

/** The engine's facades as entries, most downloaded first (the order `readFacades` gives). */
export function facadeEntries(facades: ReadonlyArray<Facade>): ReadonlyArray<Entry> {
	return facades.map((facade) => ({
		name: facade.slug,
		href: `/${facade.slug}`,
		kind: "facade",
		surface: facade.kind,
		family: undefined,
		wraps: [facade.upstream.package],
		private: false,
		summary: [LIBRARIES[facade.upstream.package], sentence(facade.tagline ?? facade.description)].filter(Boolean).join(" "),
		weekly: facade.weekly,
		tests: facade.tests,
	}));
}

/** Every entry: the families' packages, then the facades. */
export function allEntries(facades: ReadonlyArray<Facade>, downloads: ReadonlyMap<string, number>): ReadonlyArray<Entry> {
	return [...FAMILIES.flatMap((family) => familyEntries(family, downloads)), ...facadeEntries(facades)];
}

/** Every npm package the released entries wrap, once each, most downloaded first. */
export function wrappedNames(entries: ReadonlyArray<Entry>): ReadonlyArray<string> {
	const released = entries.filter((entry) => !entry.private);
	const weekly = weeklyByName(released);
	const names = [...new Set(released.flatMap((entry) => entry.wraps))];
	return names.sort((a, b) => (weekly.get(b) ?? -1) - (weekly.get(a) ?? -1));
}

/** Each wrapped npm package's downloads last week, from the facades that wrap it. */
export function weeklyByName(entries: ReadonlyArray<Entry>): ReadonlyMap<string, number> {
	const weekly = new Map<string, number>();
	for (const entry of entries) {
		const [primary] = entry.wraps;
		if (primary !== undefined && entry.weekly !== undefined) weekly.set(primary, entry.weekly);
	}
	return weekly;
}

/** A package's page on npmx.dev. */
export function npmx(name: string): string {
	return `https://npmx.dev/package/${name}`;
}

/** Weekly downloads, short: 34M, 820k. */
export function short(downloads: number): string {
	if (downloads >= 1_000_000) return `${Math.round(downloads / 100_000) / 10}M`.replace(".0M", "M");
	if (downloads >= 1_000) return `${Math.round(downloads / 1_000)}k`;
	return String(downloads);
}

function sentence(text: string): string {
	const trimmed = text.trim();
	const capital = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
	return /[.!?]$/.test(capital) ? capital : `${capital}.`;
}
