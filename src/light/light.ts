// The light over the page's photographs. Each <canvas data-light> lies on the photograph it repeats and renders its
// scene's shader (src/light/<scene>.wgsl) through vgpu: the photograph with its glow, fog, shafts and dust in white
// light, its highlights lifted into HDR headroom where the display has some. Without WebGPU, or
// when anything fails, the canvas stays transparent and the photograph shows alone.
import { effect, frame, init, sampler, surface, target, texture } from "vgpu";
import type { Effect, Frame, Gpu, ShaderSource, Surface, Target, Texture } from "vgpu";
import blurShader from "./blur.wgsl";
import brightShader from "./bright.wgsl";
import contractShader from "./contract.wgsl";
import fieldShader from "./field.wgsl";
import heroShader from "./hero.wgsl";
import pipelineShader from "./pipeline.wgsl";

/** A scene's shader, and whether it bakes static light once (its `fs_bake`, read back as `shadow`). */
interface Spec {
	readonly shader: ShaderSource;
	readonly bake: boolean;
}

/** The scenes a canvas can name in `data-light`. */
const SCENES: Readonly<Record<string, Spec>> = {
	hero: { shader: heroShader, bake: true },
	contract: { shader: contractShader, bake: false },
	pipeline: { shader: pipelineShader, bake: false },
	field: { shader: fieldShader, bake: false },
};

/** A canvas, the photograph under it, and what its next frame needs. */
interface Scene {
	readonly name: string;
	readonly spec: Spec;
	readonly canvas: HTMLCanvasElement;
	readonly photo: HTMLImageElement;
	readonly section: HTMLElement;
	state: State;
	lit: Lit;
	align: [number, number];
	visible: boolean;
	dirty: boolean;
	readonly pointer: Pointer;
	press: { readonly x: number; readonly y: number; readonly at: number } | undefined;
	/** Per element tied to the scene: its smoothed hover or focus, and where it is heading (0 or 1). */
	readonly focus: Float32Array;
	readonly focusGoal: Float32Array;
}

type State =
	| { readonly kind: "waiting" }
	| { readonly kind: "opening" }
	| { readonly kind: "open"; readonly surface: Surface; readonly main: Effect; readonly image: readonly [number, number]; readonly extended: boolean }
	| { readonly kind: "failed" };

type Open = Extract<State, { kind: "open" }>;

/** Whether the canvas shows: not yet, waiting for the photograph's own entrance, or since `at` seconds. */
type Lit = { readonly kind: "dark" } | { readonly kind: "rising" } | { readonly kind: "on"; readonly at: number };

interface Pointer {
	x: number;
	y: number;
	presence: number;
	goalX: number;
	goalY: number;
	goalPresence: number;
}

/** What every scene shares: the gpu, the clock and the display. */
interface Stage {
	readonly gpu: Gpu;
	readonly scenes: ReadonlyArray<Scene>;
	readonly still: boolean;
	readonly hdr: MediaQueryList;
	readonly start: number;
	request: number;
	last: number;
}

/** Starts the light: a scene opens as it comes near the viewport and renders while it is in view. */
export async function light(): Promise<void> {
	const canvases = document.querySelectorAll<HTMLCanvasElement>("canvas[data-light]");
	if (canvases.length === 0 || !("gpu" in navigator)) return;
	const gpu = await init().catch(() => undefined);
	if (gpu === undefined) return;
	const scenes = [...canvases].flatMap((canvas) => sceneOf(canvas) ?? []);
	const stage: Stage = {
		gpu,
		scenes,
		still: matchMedia("(prefers-reduced-motion: reduce)").matches,
		hdr: matchMedia("(dynamic-range: high)"),
		start: performance.now(),
		request: 0,
		last: 0,
	};
	const byCanvas = new Map<Element, Scene>(scenes.map((scene) => [scene.canvas, scene]));
	const near = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				const scene = byCanvas.get(entry.target);
				if (scene === undefined || !entry.isIntersecting) continue;
				near.unobserve(entry.target);
				void open(stage, scene);
			}
		},
		{ rootMargin: "75% 0px" },
	);
	const seen = new IntersectionObserver((entries) => {
		for (const entry of entries) {
			const scene = byCanvas.get(entry.target);
			if (scene !== undefined) scene.visible = entry.isIntersecting;
		}
		schedule(stage);
	});
	// A resize clears the canvas, and resize observers run after this frame's animation callbacks: drawing here keeps
	// the cleared canvas from showing for a frame.
	const sizes = new ResizeObserver((entries) => {
		for (const entry of entries) {
			const scene = byCanvas.get(entry.target);
			if (scene !== undefined) resize(scene);
		}
		draw(stage, performance.now());
		schedule(stage);
	});
	for (const scene of scenes) {
		near.observe(scene.canvas);
		seen.observe(scene.canvas);
		sizes.observe(scene.canvas);
		listen(stage, scene);
	}
	stage.hdr.addEventListener("change", () => {
		for (const scene of scenes) scene.dirty = true;
		schedule(stage);
	});
	void gpu.lost.then(() => {
		for (const scene of scenes) darken(scene);
	});
}

/** The scene a canvas names, when its markup is complete: a known scene, a photograph beside it, a section around it. */
function sceneOf(canvas: HTMLCanvasElement): Scene | undefined {
	const name = canvas.dataset["light"] ?? "";
	const spec = SCENES[name];
	const photo = canvas.parentElement?.querySelector("img");
	const section = canvas.closest("section");
	if (spec === undefined || photo == null || section === null) return undefined;
	return {
		name,
		spec,
		canvas,
		photo,
		section,
		state: { kind: "waiting" },
		lit: { kind: "dark" },
		align: alignOf(photo),
		visible: false,
		dirty: true,
		pointer: { x: 0.5, y: 0.5, presence: 0, goalX: 0.5, goalY: 0.5, goalPresence: 0 },
		press: undefined,
		focus: new Float32Array(8),
		focusGoal: new Float32Array(8),
	};
}

const PHOTO_WIDTH = 2560;

/**
 * Prepares a scene: the photograph as a texture, its glow and baked light, the canvas in extended range, and the
 * shader compiled. A failure leaves the photograph alone.
 */
async function open(stage: Stage, scene: Scene): Promise<void> {
	scene.state = { kind: "opening" };
	try {
		const { gpu } = stage;
		await scene.photo.decode();
		// The canvas never exceeds MAX_PIXELS, so a photograph wider than PHOTO_WIDTH would only cost memory.
		const width = Math.min(scene.photo.naturalWidth, PHOTO_WIDTH);
		const bitmap = await createImageBitmap(scene.photo, { resizeWidth: width, resizeQuality: "high" });
		const image = [bitmap.width, bitmap.height] as const;
		const photo = texture(gpu, {
			kind: "2d",
			size: image,
			format: "rgba8unorm-srgb",
			usage: ["texture_binding", "copy_dst", "render_attachment"],
			label: `${scene.name}.photo`,
		});
		gpu.gpu.queue.copyExternalImageToTexture({ source: bitmap }, { texture: photo.gpu }, image);
		bitmap.close();
		const filtering = sampler(gpu, { minFilter: "linear", magFilter: "linear" });
		const canvasSurface = surface(gpu, scene.canvas, {
			format: "rgba16float",
			alphaMode: "opaque",
			size: pixelsOf(scene.canvas),
			label: scene.name,
		});
		const extended = extend(canvasSurface);
		const main = effect(gpu, scene.spec.shader, {
			label: scene.name,
			set: { photo, filtering, ...glowOf(gpu, photo, image, filtering), ...bakeOf(gpu, scene, image), ...paletteOf(scene.canvas) },
		});
		await main.compile(canvasSurface);
		scene.state = { kind: "open", surface: canvasSurface, main, image, extended };
		scene.dirty = true;
		schedule(stage);
	} catch (error) {
		scene.state = { kind: "failed" };
		console.warn(`Effectified: the ${scene.name} scene shows its photograph without light`, error);
	}
}

/**
 * The photograph's glow, computed once: its highlights blurred at a quarter of its size (`glow`, the close halo) and
 * a sixteenth (`haze`, light in the air). The scenes animate how much of each they add, never the blur.
 */
function glowOf(gpu: Gpu, photo: Texture, image: readonly [number, number], filtering: GPUSampler): { glow: Target; haze: Target } {
	const glow = target(gpu, { size: scaled(image, 1 / 4), format: "rgba16float" });
	const glowSwap = target(gpu, { size: scaled(image, 1 / 4), format: "rgba16float" });
	const haze = target(gpu, { size: scaled(image, 1 / 16), format: "rgba16float" });
	const hazeSwap = target(gpu, { size: scaled(image, 1 / 16), format: "rgba16float" });
	const bright = effect(gpu, brightShader, { set: { photo, filtering } });
	const blur = effect(gpu, blurShader, { set: { filtering } });
	frame(gpu, (current) => {
		current.pass(glow, bright);
		spread(current, blur, glow, glowSwap, 1);
		spread(current, blur, glow, glowSwap, 2);
		blurInto(current, blur, glow, hazeSwap, [1, 0]);
		blurInto(current, blur, hazeSwap, haze, [0, 1]);
		spread(current, blur, haze, hazeSwap, 1.5);
		spread(current, blur, haze, hazeSwap, 3);
	});
	bright.dispose();
	blur.dispose();
	return { glow, haze };
}

/** Blurs `from` in place, across into `swap` and back down, with taps `step` pixels apart. */
function spread(current: Frame, blur: Effect, from: Target, swap: Target, step: number): void {
	blurInto(current, blur, from, swap, [step, 0]);
	blurInto(current, blur, swap, from, [0, step]);
}

function blurInto(current: Frame, blur: Effect, from: Target, into: Target, direction: readonly [number, number]): void {
	blur.set({ blur: { direction }, source: from });
	current.pass(into, blur);
}

/** The scene's static light, baked once by its `fs_bake` into `shadow`, for the scenes that bake. */
function bakeOf(gpu: Gpu, scene: Scene, image: readonly [number, number]): { shadow?: Target } {
	if (!scene.spec.bake) return {};
	const shadow = target(gpu, { size: scaled(image, 512 / image[0]), format: "rgba16float" });
	const bake = effect(gpu, scene.spec.shader, { label: `${scene.name}.bake`, entry: { fragment: "fs_bake" } });
	frame(gpu, (current) => current.pass(shadow, bake));
	bake.dispose();
	return { shadow };
}

/** The `palette` a canvas names in `data-tones` (the promises' colours, `#rrggbb`), for the scenes that have one. */
function paletteOf(canvas: HTMLCanvasElement): { palette?: { tones: Array<[number, number, number, number]> } } {
	const tones = canvas.dataset["tones"];
	if (tones === undefined) return {};
	const parsed: unknown = JSON.parse(tones);
	if (!Array.isArray(parsed) || !parsed.every((tone) => typeof tone === "string" && /^#[0-9a-f]{6}$/i.test(tone))) {
		throw new Error(`data-tones is not a list of #rrggbb colours: ${tones}`);
	}
	const channel = (tone: string, at: number) => Number.parseInt(tone.slice(at, at + 2), 16) / 255;
	return { palette: { tones: parsed.map((tone: string) => [channel(tone, 1), channel(tone, 3), channel(tone, 5), 1]) } };
}

/**
 * Asks the canvas for extended range, which vgpu's surface has no option for, keeping the rest of the configuration
 * vgpu gave it, and says whether the browser agreed. Nothing has drawn to the canvas yet, so configuring it again
 * loses nothing. A browser without `getConfiguration` predates extended range too.
 */
function extend(canvasSurface: Surface): boolean {
	const context = canvasSurface.context;
	const current = "getConfiguration" in context ? context.getConfiguration() : null;
	if (current === null) return false;
	context.configure({ ...current, toneMapping: { mode: "extended" } });
	return context.getConfiguration()?.toneMapping?.mode === "extended";
}

// Canvas pixels per scene at most: past this the light renders at a lower density than the screen's.
const MAX_PIXELS = 3_200_000;

/** The canvas's size in pixels: its CSS size at the screen's density, two pixels per CSS pixel at most. */
function pixelsOf(canvas: HTMLCanvasElement): readonly [number, number] {
	const width = canvas.clientWidth;
	const height = canvas.clientHeight;
	const density = Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
	return [Math.max(1, Math.round(width * density)), Math.max(1, Math.round(height * density))];
}

function scaled(size: readonly [number, number], by: number): readonly [number, number] {
	return [Math.max(1, Math.round(size[0] * by)), Math.max(1, Math.round(size[1] * by))];
}

/** The photograph's CSS object-position as fractions of the space it leaves; the breakpoints change it. */
function alignOf(photo: HTMLImageElement): [number, number] {
	const [x = "50%", y = "50%"] = getComputedStyle(photo).objectPosition.split(" ");
	const fraction = (value: string) => (value.endsWith("%") ? Number.parseFloat(value) / 100 : 0.5);
	return [fraction(x), fraction(y)];
}

function resize(scene: Scene): void {
	scene.align = alignOf(scene.photo);
	scene.dirty = true;
	if (scene.state.kind === "open") scene.state.surface.resize(pixelsOf(scene.canvas));
}

/** Wires the pointer, presses, and the elements the canvas names in `data-focus` (within its section) to the scene. */
function listen(stage: Stage, scene: Scene): void {
	const aim = (event: PointerEvent) => {
		const box = scene.canvas.getBoundingClientRect();
		scene.pointer.goalX = (event.clientX - box.left) / box.width;
		scene.pointer.goalY = (event.clientY - box.top) / box.height;
		scene.pointer.goalPresence = 1;
	};
	scene.section.addEventListener("pointermove", aim);
	scene.section.addEventListener("pointerleave", () => {
		scene.pointer.goalPresence = 0;
	});
	scene.section.addEventListener("pointerdown", (event) => {
		aim(event);
		scene.press = { x: scene.pointer.goalX, y: scene.pointer.goalY, at: (performance.now() - stage.start) / 1000 };
	});
	const selector = scene.canvas.dataset["focus"];
	if (selector === undefined) return;
	const items = [...scene.section.querySelectorAll<HTMLElement>(selector)].slice(0, scene.focusGoal.length);
	items.forEach((item, index) => {
		// An element counts as focused while the pointer or focus is on it, or while the page marks it `data-active`
		// (the pinned contract does, for the promise being read).
		let pointed = false;
		const aim = (): void => {
			scene.focusGoal[index] = pointed || item.hasAttribute("data-active") ? 1 : 0;
			scene.dirty = true;
			schedule(stage);
		};
		const point = (on: boolean) => () => {
			pointed = on;
			aim();
		};
		item.addEventListener("pointerenter", point(true));
		item.addEventListener("pointerleave", point(false));
		item.addEventListener("focusin", point(true));
		item.addEventListener("focusout", point(false));
		new MutationObserver(aim).observe(item, { attributes: true, attributeFilter: ["data-active"] });
	});
}

function schedule(stage: Stage): void {
	if (stage.request === 0) stage.request = requestAnimationFrame((now) => tick(stage, now));
}

// The shortest gap between frames: 60 per second, also on faster screens. Fog drifts; it does not need 120.
const FRAME_MS = 1000 / 60 - 2;

/**
 * The frame loop. With motion it draws every frame while a scene is in view; under prefers-reduced-motion only when
 * something changed (a size, a hover, the display), at a fixed moment.
 */
function tick(stage: Stage, now: number): void {
	stage.request = 0;
	if (!stage.still && now - stage.last < FRAME_MS) schedule(stage);
	else if (draw(stage, now) && !stage.still) schedule(stage);
}

/** Renders every open scene in view that needs a frame, all in one vgpu frame; says whether there was one. */
function draw(stage: Stage, now: number): boolean {
	const due = stage.scenes.flatMap((scene) =>
		scene.state.kind === "open" && scene.visible && (scene.dirty || !stage.still) ? [{ scene, open: scene.state }] : [],
	);
	if (due.length === 0) return false;
	const dt = stage.still ? Number.POSITIVE_INFINITY : Math.min(0.1, (now - stage.last) / 1000);
	stage.last = now;
	try {
		frame(stage.gpu, (current) => {
			for (const { scene, open } of due) {
				open.main.set({ frame: frameOf(stage, scene, open, now, dt) });
				current.pass(open.surface, open.main);
			}
		});
	} catch (error) {
		console.warn("Effectified: the light stopped", error);
		for (const scene of stage.scenes) darken(scene);
		return false;
	}
	for (const { scene } of due) {
		scene.dirty = false;
		if (scene.lit.kind === "dark") void rise(stage, scene);
	}
	return true;
}

// The brightest value sent to an HDR display, as a multiple of SDR white; the shaders shoulder up to it.
const HDR_PEAK = 3;
// Seconds a scene's light takes to come on, and the moment it holds still at under reduced motion.
const INTRO_SECONDS = 2.6;
const STILL_TIME = 21;

/** The scene's `frame` uniform (src/light/common.wgsl), easing its pointer and focus toward where they head. */
function frameOf(stage: Stage, scene: Scene, open: Open, now: number, dt: number) {
	const seconds = (now - stage.start) / 1000;
	const pointer = scene.pointer;
	pointer.x = approach(pointer.x, pointer.goalX, dt, 5);
	pointer.y = approach(pointer.y, pointer.goalY, dt, 5);
	pointer.presence = approach(pointer.presence, pointer.goalPresence, dt, 2.5);
	for (let index = 0; index < scene.focus.length; index++) {
		scene.focus[index] = approach(scene.focus[index] ?? 0, scene.focusGoal[index] ?? 0, dt, 7);
	}
	const press = scene.press;
	const lit = scene.lit;
	return {
		resolution: open.surface.size,
		image: open.image,
		align: scene.align,
		pointer: [pointer.x, pointer.y],
		press: press === undefined || stage.still ? [0, 0, 0, 0] : [press.x, press.y, seconds - press.at, 1],
		focus: [scene.focus.subarray(0, 4), scene.focus.subarray(4, 8)],
		time: stage.still ? STILL_TIME : seconds,
		headroom: open.extended && stage.hdr.matches ? HDR_PEAK : 1,
		presence: stage.still ? 0 : pointer.presence,
		intro: lit.kind !== "on" ? 0 : stage.still ? 1 : Math.min(1, (seconds - lit.at) / INTRO_SECONDS),
	};
}

/** `value` moved toward `goal` for `dt` seconds at `rate` per second; an infinite `dt` arrives at once. */
function approach(value: number, goal: number, dt: number, rate: number): number {
	return goal + (value - goal) * Math.exp(-dt * rate);
}

/**
 * Shows a rendered scene's canvas once the photograph under it has finished its own entrance (the hero's light-up),
 * so the light comes on as a second beat instead of fighting the first.
 */
async function rise(stage: Stage, scene: Scene): Promise<void> {
	scene.lit = { kind: "rising" };
	const entrances = scene.photo.getAnimations().filter((animation) => animation.timeline === document.timeline);
	await Promise.all(entrances.map((animation) => animation.finished)).catch(() => undefined);
	if (scene.state.kind !== "open") return;
	scene.lit = { kind: "on", at: (performance.now() - stage.start) / 1000 };
	scene.canvas.dataset["lit"] = "";
	scene.dirty = true;
	schedule(stage);
}

function darken(scene: Scene): void {
	scene.state = { kind: "failed" };
	delete scene.canvas.dataset["lit"];
}
