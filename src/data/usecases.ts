// What people build with Effectified, the page's case for it: each use case is a stack someone already runs, the
// Effectified packages it takes, and a short program in them. The programs use only calls the packages' generated
// examples and READMEs show (effectified/packages, targets/*/package/docs.json; effectified/pi, packages/*/README.md);
// names they don't import stand for the reader's own code, which the page says under the use cases.

/** One use case. Copy marks Effect's concepts with backticks (src/components/Prose.astro). */
export interface UseCase {
	readonly id: string;
	/** Short, for the tab. */
	readonly tab: string;
	readonly title: string;
	readonly pitch: string;
	/** The Effectified packages its code imports, by name (after `@effectified/`). */
	readonly packages: ReadonlyArray<string>;
	/**
	 * The tagged errors its code's calls can fail with, the ones worth naming. The build checks each against the
	 * errors the facades declare (src/components/UseCases.astro).
	 */
	readonly errors: ReadonlyArray<string>;
	readonly code: string;
	/** What changes, one line each. */
	readonly gains: ReadonlyArray<string>;
}

export const USE_CASES: ReadonlyArray<UseCase> = [
	{
		id: "react",
		tab: "From React to Effect UI",
		title: "Your React app's libraries, in Effect UI.",
		pitch:
			"Moving to Effect UI doesn't mean giving up the components you rely on. Charts, editors, maps and terminals become mounts that live and die with their element; Material, Fluent and Web Awesome components bind from their manifests. What they do comes back as typed messages to your Model.",
		packages: ["material-web", "chart.js", "codemirror-view"],
		errors: ["MaterialWebError", "ChartJsError", "ViewError"],
		code: `import { Mount } from "@effect/ui";
import { ChartMount } from "@effectified/chart.js";
import { EditorMount } from "@effectified/codemirror-view";
import { FilledButton, OutlinedTextField, OutlinedTextFieldChanges }
  from "@effectified/material-web";

// No useEffect, no refs, no cleanup to forget: each library is a
// mount, and what it does comes back to update() as a message.
view: (h, model) =>
  h.div.children(
    OutlinedTextField(h)
      .label("Query")
      .value(model.query)
      .onMount(
        OutlinedTextFieldChanges({}).pipe(
          Mount.map(({ value }) => Message.Typed({ query: value })),
        ),
      ),
    h.canvas.onMount(
      ChartMount({ config: chartOf(model.results) }).pipe(
        Mount.map(({ index }) => Message.Picked({ index })),
      ),
    ),
    h.div.onMount(
      EditorMount({ doc: model.notes, extensions }).pipe(
        Mount.map((change) =>
          change._tag === "DocChanged"
            ? Message.Edited({ doc: change.doc })
            : Message.Moved({ anchor: change.anchor, head: change.head }),
        ),
      ),
    ),
    FilledButton(h).on("click", () => Message.Saved()).children("Save"),
  ),`,
		gains: [
			"A chart or an editor is torn down when its element leaves: no leaked listeners.",
			"Its events are a `Schema` of messages: `update` sees every one, typed.",
			"The same Model drives them all, so state lives in one place.",
		],
	},
	{
		id: "media",
		tab: "Screenshots & images",
		title: "Screenshots and thumbnails that clean up after themselves.",
		pitch:
			"A headless browser and an image pipeline are the classic leak: a page that never closes, a timeout that only stops the waiting. Here the browser lives in a `Scope`, a timeout closes it, and every failure has a name.",
		packages: ["puppeteer-core", "sharp"],
		errors: ["TimeoutError", "ProtocolError", "PuppeteerError", "SharpError"],
		code: `import { Effect } from "effect";
import { launch } from "@effectified/puppeteer-core";
import { sharp } from "@effectified/sharp";

const thumbnail = (url: string) =>
  Effect.gen(function* () {
    // Closed with the scope, whatever happens.
    const browser = yield* launch({ executablePath });
    const page = yield* browser.newPage();
    yield* page.goto(url);
    const png = yield* page.screenshot();
    return yield* (yield* sharp(png)).resize(640).webp().toBuffer();
  }).pipe(
    Effect.scoped,
    Effect.timeout("15 seconds"), // the scope closes the browser
    Effect.retry({ times: 2 }),
  );

// Four at a time; one failing interrupts the rest.
const thumbnails = Effect.forEach(urls, thumbnail, { concurrency: 4 });`,
		gains: [
			"The browser closes when the `Scope` does: on success, on failure, on timeout.",
			"On a timeout the `Scope` closes the browser, so no page keeps running behind you.",
			"`TimeoutError`, `ProtocolError` and `SharpError` are in the type, ready for `catchTag`.",
		],
	},
	{
		id: "jobs",
		tab: "Jobs & email",
		title: "Background jobs that send email, and retry like you meant it.",
		pitch:
			"Queues and mail are where errors hide: a rejected promise in a worker, an SMTP code you never see. Worker events arrive as a `Stream`, every email is an `Effect` with its own retry schedule, and the transport is a service you swap in tests.",
		packages: ["bullmq", "nodemailer"],
		errors: ["BullmqError", "ConnectionClosedError", "NodemailerError"],
		code: `import { Effect, Schedule, Stream } from "effect";
import { events, makeWorker } from "@effectified/bullmq";
import { createTransport, NodemailerMail } from "@effectified/nodemailer";

const welcome = Effect.gen(function* () {
  const mail = yield* NodemailerMail;
  const worker = yield* makeWorker("signups", processSignup, { connection });
  // Finished jobs are a Stream; each email, an Effect with a schedule.
  yield* events.Worker.completed(worker).pipe(
    Stream.mapEffect(([job]) =>
      mail.sendMail(welcomeFor(job)).pipe(
        // Retry a dropped connection, not a wrong password.
        Effect.retry({
          schedule: Schedule.exponential("1 second"),
          times: 5,
          while: (error) => error.reason._tag === "ECONNECTION",
        }),
      ),
    ),
    Stream.runDrain,
  );
});

// SMTP in production, JSON in tests: the program doesn't change.
const MailLive = NodemailerMail.layer(createTransport(smtp));
const MailTest = NodemailerMail.layer(
  createTransport({ jsonTransport: true }),
);`,
		gains: [
			"Worker events are a `Stream`, typed by bullmq's own listeners: map, filter, merge, run.",
			"`NodemailerError` carries upstream's code as its reason (`ECONNECTION`, `EAUTH`): retry what's worth retrying, `catchReason` the rest.",
			"The transport is a `Layer`: swap it for tests without mocking a module.",
		],
	},
	{
		id: "agents",
		tab: "AI agents",
		title: "Agents that know what can go wrong before they run.",
		pitch:
			"Pi's agent harness, Effect-native: models as a service, requests as `Effect`s and `Stream`s, and plugins for the parts every product needs: guards on tools, budgets on spend, a recorder, a second-model review. `pi-thread` composes them the way a product would, as one `Layer`.",
		packages: ["pi-thread", "pi-ai", "pi-durable"],
		errors: ["DurableError", "GrantError", "SwarmFaulted"],
		code: `import { Effect, Layer } from "effect";
import { fromPiModelRef } from "@effectified/pi-ai";
import { Storage, ToolName } from "@effectified/pi-durable";
import { Composition, ThreadKey, Threads } from "@effectified/pi-thread";

// Guard, budget, router, recorder and review, in the order their
// READMEs require: one Layer, over your storage and your ports.
const live = Composition.open(config).pipe(
  Layer.provide(Storage.sql()),
  Layer.provide(ports),
);

const outcome = Threads.Threads.use((threads) =>
  threads.work({
    thread: ThreadKey.make("thread-42"), // also the idempotency key
    task: "What is record 42 called?",
    model: fromPiModelRef({ provider: "router", modelId: "author" }),
    grant: { tools: [ToolName.make("lookup")], classification: "internal" },
    cap: 1_000_000n, // what this thread may spend, in micro units
  }),
).pipe(Effect.provide(live));
// Reviewed, Answered, Held, BudgetStopped, Errored, Cancelled, ...`,
		gains: [
			"Every way a thread ends is a case of its `Outcome`: reviewed, held for a person, stopped by the budget, cancelled.",
			"The budget reserves before each model request and settles after; a request it refuses is never sent.",
			"Interrupting the `Fiber` aborts the provider request: nothing keeps generating after you've moved on.",
		],
	},
	{
		id: "devtools",
		tab: "Dev tools",
		title: "Git and terminals, typed down to the failing command.",
		pitch:
			"Tools that shell out fail in a hundred ways. Every git command is an `Effect` whose failure says which operation broke, and a terminal is a mount fed from your Model, its keystrokes coming back as messages.",
		packages: ["simple-git", "xterm"],
		errors: ["GitError", "GitResponseError", "XtermError"],
		code: `import { Mount } from "@effect/ui";
import { Effect } from "effect";
import { simpleGit } from "@effectified/simple-git";
import { TerminalMount } from "@effectified/xterm";

const commitReadme = Effect.gen(function* () {
  const git = yield* simpleGit(directory);
  yield* git.add("README.md");
  yield* git.commit("docs: readme");
  // log keeps its type parameter: log<T = DefaultLogFields>().
  return yield* git.log();
}).pipe(
  Effect.catchTag("GitError", (error) =>
    Effect.logWarning(\`git \${error.operation} failed\`),
  ),
);

// The terminal is a mount: it closes with its element, and
// keystrokes come back to update() as messages.
h.div.onMount(
  TerminalMount({ options: { fontSize: 14 }, output: model.output }).pipe(
    Mount.map((event) =>
      event._tag === "Data"
        ? Message.Typed({ data: event.data })
        : Message.Resized({ cols: event.cols, rows: event.rows }),
    ),
  ),
),`,
		gains: [
			"`GitError` and `GitResponseError` say which command failed, not just that one did.",
			"Generics survive: `log` returns the fields you asked for.",
			"A terminal is a mount: it closes with its element, keystrokes arrive as messages.",
		],
	},
];
