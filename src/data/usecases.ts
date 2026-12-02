// What people build with Effectified, the page's case for it: each use case is a stack someone already runs, the
// Effectified packages it takes, and a short program in them. The programs use only calls the facades' generated
// examples show (effectified/packages, targets/*/package/docs.json); helpers they assume are named in plain words.

/** One use case. Copy marks Effect's concepts with backticks (src/components/Prose.astro). */
export interface UseCase {
	readonly id: string;
	/** Short, for the tab. */
	readonly tab: string;
	readonly title: string;
	readonly pitch: string;
	/** The Effectified packages it uses, by name (after `@effectified/`). */
	readonly packages: ReadonlyArray<string>;
	readonly code: string;
	/** What changes, one line each. */
	readonly gains: ReadonlyArray<string>;
}

export const USE_CASES: ReadonlyArray<UseCase> = [
	{
		id: "react",
		tab: "React to Effect UI",
		title: "Your React app's libraries, in Effect UI.",
		pitch:
			"Moving to Effect UI doesn't mean giving up the components you rely on. Charts, editors, maps and terminals become mounts that live and die with their element; Material, Fluent and Web Awesome components bind from their manifests. What they do comes back as typed messages to your Model.",
		packages: ["chart.js", "codemirror-view", "maplibre-gl", "material-web", "xterm", "motion"],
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
			"A chart, an editor or a map is torn down when its element leaves: no leaked listeners.",
			"Its events are a `Schema` of messages: `update` sees every one, typed.",
			"The same Model drives them all, so state lives in one place.",
		],
	},
	{
		id: "media",
		tab: "Screenshots & images",
		title: "Screenshots and thumbnails that clean up after themselves.",
		pitch:
			"A headless browser and an image pipeline are the classic leak: a page that never closes, a timeout that only stops the waiting. Here the browser lives in a `Scope`, the timeout interrupts the work, and every failure has a name.",
		packages: ["puppeteer-core", "sharp"],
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
    Effect.timeout("15 seconds"), // stops the work, not just the waiting
    Effect.retry({ times: 2 }),
  );

// Four at a time; one failing interrupts the rest.
const thumbnails = Effect.forEach(urls, thumbnail, { concurrency: 4 });`,
		gains: [
			"The browser closes when the `Scope` does: on success, on failure, on timeout.",
			"`Effect.timeout` interrupts the page, so nothing keeps running behind you.",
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
		code: `import { Effect, Schedule, Stream } from "effect";
import { events, makeWorker } from "@effectified/bullmq";
import { createTransport, NodemailerMail } from "@effectified/nodemailer";

const welcome = Effect.gen(function* () {
  const mail = yield* NodemailerMail;
  const worker = yield* makeWorker("signups", process, { connection });
  // Finished jobs are a Stream; each email, an Effect with a schedule.
  yield* events.Worker.completed(worker).pipe(
    Stream.mapEffect(([job]) =>
      mail.sendMail(welcomeFor(job)).pipe(
        Effect.retry({ schedule: Schedule.exponential("1 second"), times: 5 }),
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
			"`NodemailerError` keeps upstream's code (`ECONNECTION`, `EAUTH`): retry what's worth retrying.",
			"The transport is a `Layer`: swap it for tests without mocking a module.",
		],
	},
	{
		id: "agents",
		tab: "AI agents",
		title: "Agents that know what can go wrong before they run.",
		pitch:
			"Pi's agent harness, Effect-native: models as a service, requests as `Effect`s and `Stream`s, and plugins for the parts every product needs: guards on tools, budgets on spend, a recorder, a second-model review. Compose them; the type keeps track.",
		packages: ["pi-ai", "pi-durable", "pi-guard", "pi-budget", "pi-thread"],
		code: `import { anthropicProvider }
  from "@earendil-works/pi-ai/providers/anthropic";
import { Effect } from "effect";
import { complete, getModel, Models } from "@effectified/pi-ai";

const answer = Effect.gen(function* () {
  const model = yield* getModel({
    provider: "anthropic",
    modelId: "claude-opus-4-7",
  });
  return yield* complete(model, context);
}).pipe(
  Effect.timeout("30 seconds"),
  // A failed request has a name; it can't pass for an answer.
  Effect.catchTag("ModelRequestError", () => fallback),
  Effect.provide(Models.layer([anthropicProvider()])),
);`,
		gains: [
			"`ModelNotFound` and `ModelRequestError` are tagged: an agent reads the type and handles them.",
			"Interrupting the `Fiber` aborts the provider request: nothing keeps generating after you've moved on.",
			"`pi-thread` composes guard, budget, recorder and review, the way a product would.",
		],
	},
	{
		id: "devtools",
		tab: "Dev tools",
		title: "Git and terminals, typed down to the failing command.",
		pitch:
			"Tools that shell out fail in a hundred ways. Every git command is an `Effect` whose failure says which operation broke, and a terminal is a mount fed from your Model, its keystrokes coming back as messages.",
		packages: ["simple-git", "xterm"],
		code: `import { Effect } from "effect";
import { simpleGit } from "@effectified/simple-git";

const git = yield* simpleGit(directory);
yield* git.add("README.md");
const commit = yield* git.commit("docs: readme");
// log keeps its type parameter: log<T = DefaultLogFields>().
const log = yield* git.log();

const switched = yield* git.checkout(branch).pipe(
  Effect.as("checked out"),
  Effect.catchTag("GitError", (error) =>
    Effect.succeed(\`\${error.operation} failed\`),
  ),
);`,
		gains: [
			"`GitError` and `GitResponseError` say which command failed, not just that one did.",
			"Generics survive: `log` returns the fields you asked for.",
			"A terminal is a mount: it closes with its element, keystrokes arrive as messages.",
		],
	},
];
