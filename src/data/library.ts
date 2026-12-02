// Every Effectified package as one list, the way the page shows them together: the packages of each family (Pi) and
// the engine's facades, each with the npm packages it wraps. Links to other packages go to npmx.dev.

import { FAMILIES, type Family, type Kind } from "./catalog";
import { type Facade, piLatestUrl } from "./packages";

/** One Effectified package. */
export interface Entry {
	/** The name after `@effectified/`. */
	readonly name: string;
	/** Its page, or the tarball of its newest release; undefined when it is not released (private, docs). */
	readonly href: string | undefined;
	readonly kind: Kind;
	/** `ui`: native to Effect UI (web components, mounts). */
	readonly surface: "runtime" | "ui";
	/** The family it belongs to, for families' packages. */
	readonly family: string | undefined;
	/** The npm packages it wraps or builds on. */
	readonly wraps: ReadonlyArray<string>;
	readonly summary: string;
	/** The wrapped library's npm downloads last week, when known. */
	readonly weekly: number | undefined;
	/** Behaviour tests run against the real library, when known. */
	readonly tests: number | undefined;
}

/** A family's packages as entries. */
export function familyEntries(family: Family): ReadonlyArray<Entry> {
	return family.packages.map((pkg) => ({
		name: pkg.name,
		href: pkg.kind === "docs" || pkg.private === true ? undefined : piLatestUrl(pkg.name),
		kind: pkg.kind,
		surface: "runtime",
		family: family.id,
		wraps: pkg.wraps.map((wrap) => `${family.upstream.scope}/${wrap}`),
		summary: pkg.summary,
		weekly: undefined,
		tests: undefined,
	}));
}

/** The engine's facades as entries, most downloaded first (the order `readFacades` gives). */
export function facadeEntries(facades: ReadonlyArray<Facade>): ReadonlyArray<Entry> {
	return facades.map((facade) => ({
		name: facade.slug,
		href: `/${facade.slug}`,
		kind: "facade",
		surface: facade.kind,
		family: undefined,
		wraps: [facade.upstream.package],
		summary: sentence(facade.tagline ?? facade.description),
		weekly: facade.weekly,
		tests: facade.tests,
	}));
}

/** Every entry: the families' packages, then the facades. */
export function allEntries(facades: ReadonlyArray<Facade>): ReadonlyArray<Entry> {
	return [...FAMILIES.flatMap(familyEntries), ...facadeEntries(facades)];
}

/**
 * Every npm package the entries wrap, once each: the most downloaded libraries first, a family's packages woven in
 * between them, so a list of them reads as both.
 */
export function wrappedNames(entries: ReadonlyArray<Entry>): ReadonlyArray<string> {
	const byDownloads = [...entries].sort((a, b) => (b.weekly ?? -1) - (a.weekly ?? -1));
	const popular = [...new Set(byDownloads.filter((entry) => entry.weekly !== undefined).flatMap((entry) => entry.wraps))];
	const family = [...new Set(byDownloads.filter((entry) => entry.weekly === undefined).flatMap((entry) => entry.wraps))];
	return Array.from({ length: Math.max(popular.length, family.length) }, (_, index) => [popular[index], family[index]])
		.flat()
		.filter((name): name is string => name !== undefined);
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
