const { saveDeprecations } = require("../../spec/helpers/deprecations");
let resetDeprecations;
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const Grim = require("@lumine-code/grim");
const fs = require("node:fs");
const os = require("node:os");
const path = require("path");

describe("DeprecationCopView", () => {
  let [deprecationCopView, workspaceElement] = [];

  beforeEach(async (testContext) => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);

    resetDeprecations = saveDeprecations(Grim);
    Grim.clearDeprecations();
    const deprecatedMethod = () => Grim.deprecate("A test deprecation. This isn't used");
    deprecatedMethod();

    testContext.mock.method(Grim, "deprecate", () => {}); // Don't fail tests if when using deprecated APIs in deprecation cop's activation
    const activationPromise = lumine.packages.activatePackage("deprecation-cop");

    lumine.commands.dispatch(workspaceElement, "deprecation-cop:view");

    await activationPromise;

    await conditionPromise(
      () => (deprecationCopView = lumine.workspace.getActivePane().getActiveItem()),
    );

    Grim.deprecate.mock.restore();
  });

  afterEach(() => resetDeprecations());

  function fakeReport(t, stacks) {
    // The test runner checks the actual Grim singleton for new deprecations
    // before node:test restores its mocks.
    return t.mock.method(Grim, "getDeprecations", () => [
      { getCallCount: () => stacks.length, getStacks: () => stacks },
    ]);
  }

  it("resolves repeated frames once per report and respects a new owner on refresh", (t) => {
    const directory = path.join(os.tmpdir(), "report-package");
    const fileName = path.join(directory, "lib", "legacy.js");
    const stacks = Array.from({ length: 60 }, () =>
      Object.assign([{}, { fileName }], { callCount: 1 }),
    );
    const report = fakeReport(t, stacks);
    let owner = "first";
    const paths = t.mock.method(
      deprecationCopView,
      "getPackagePathsByPackageName",
      () => new Map([[owner, directory]]),
    );
    try {
      assert.equal(deprecationCopView.getDeprecatedCallsByPackageName().first.length, 60);
      assert.equal(paths.mock.callCount(), 1);
      owner = "second";
      assert.equal(deprecationCopView.getDeprecatedCallsByPackageName().second.length, 60);
      assert.equal(paths.mock.callCount(), 2);
    } finally {
      report.mock.restore();
    }
  });

  it("groups packages whose names overlap ordinary object properties", async (t) => {
    const names = ["constructor", "toString", "__proto__"];
    const stacks = names.map((packageName) =>
      Object.assign([], { callCount: 1, metadata: { packageName } }),
    );
    const report = fakeReport(t, stacks);
    try {
      await deprecationCopView.update();
    } finally {
      report.mock.restore();
    }
    const rows = [...deprecationCopView.element.querySelectorAll(".deprecation")];
    assert.deepEqual(
      rows.map((li) => li.dataset.packageName),
      names.toSorted(),
    );
    for (const row of rows) assert.match(row.textContent, /1 deprecation/);
  });

  it("keeps punctuation in the issue title and scopes the search to the same repository", async (t) => {
    const title = "A#b & c+d is deprecated.";
    const issue = { title, state: "open" };
    const fetch = t.mock.method(window, "fetch", async () => ({
      ok: true,
      json: async () => ({ items: [issue] }),
    }));
    assert.equal(
      await deprecationCopView.findSimilarIssue("https://github.com/lumine-code/example/", title),
      issue,
    );
    const requested = new URL(fetch.mock.calls[0].arguments[0]);
    assert.equal(requested.searchParams.get("q"), title + " repo:lumine-code/example");
    assert.equal(requested.searchParams.get("sort"), "created");
    assert.equal(requested.hash, "");
  });

  it("renders Markdown and stack frames only for expanded groups", async (testContext) => {
    assert.match(deprecationCopView.element.textContent, /Deprecated calls/);
    const render = testContext.mock.method(lumine.tools.markdown, "render");
    const header = deprecationCopView.element.querySelector(".deprecation-info");
    await deprecationCopView.update();
    assert.match(header.textContent, /\(1 deprecation\)/);
    assert.equal(render.mock.callCount(), 0);
    assert.equal(deprecationCopView.element.querySelector(".stack-trace"), null);
    header.click();
    assert.match(deprecationCopView.element.textContent, /This isn't used/);
    assert.notEqual(deprecationCopView.element.querySelector(".stack-trace"), null);
    assert.ok(render.mock.callCount() > 0);
    header.click();
    assert.equal(deprecationCopView.element.querySelector(".stack-trace"), null);
  });

  it("shows project-relative stack labels and retains the original location", async (testContext) => {
    const project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "deprecation-cop-"));
    const relative = path.join("signal-demo", "lib", "main.js");
    const fileName = path.join(project, relative);
    const location = `${fileName}:8:8`;
    const stack = [{ functionName: "legacyAverage", fileName, location }];
    const deprecation = { getMessage: () => "A test deprecation" };
    const originalPaths = lumine.project.getPaths();
    try {
      lumine.project.setPaths([project], { exact: true, mustExist: true });
      const returnValue = {
        "": [{ deprecation, stack }],
      };
      testContext.mock.method(
        deprecationCopView,
        "getDeprecatedCallsByPackageName",
        () => returnValue,
      );
      const openLocation = testContext.mock.method(deprecationCopView, "openLocation", () => {});
      deprecationCopView.expandedPackages.add("");
      await deprecationCopView.update();
      const link = deprecationCopView.element.querySelector(".stack-line-location");
      assert.equal(link.textContent, `${relative}:8:8`);
      assert.equal(link.getAttribute("href"), location);
      link.click();
      assert.deepEqual(globalThis.callArgs(openLocation), [[location]]);
      const report = deprecationCopView.buildIssueReport(deprecation, stack);
      assert.ok(report.includes(location));
      const write = testContext.mock.method(
        lumine.clipboard,
        "write",
        globalThis.mockResult.value(Promise.resolve()),
      );
      await deprecationCopView.copyIssueReport(report);
      assert.deepEqual(globalThis.callArgs(write), [[report]]);
    } finally {
      lumine.project.setPaths(originalPaths);
      fs.rmdirSync(project);
    }
  });

  it("routes readonly keyboard scrolling around native bindings without pulsing for updates", async (testContext) => {
    const element = deprecationCopView.element;
    const reveal = testContext.mock.method(lumine.scrollbars, "reveal", () => {});
    await deprecationCopView.update();
    assert.equal(reveal.mock.callCount(), 0);
    const filler = document.createElement("div");
    filler.style.minHeight = "1200px";
    element.append(filler);
    const style = element.getAttribute("style");
    try {
      element.style.height = "120px";
      element.style.maxHeight = "120px";
      element.scrollTop = 0;
      lumine.keymaps.loadBundledKeymaps();
      element.focus();
      const key = new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true });
      Object.defineProperty(key, "target", { value: element });
      lumine.keymaps.handleKeyboardEvent(key);
      assert.equal(key.defaultPrevented, true);
      assert.ok(element.scrollTop > 0);
      assert.deepEqual(globalThis.callArgs(reveal), [[element]]);
      const button = element.querySelector("button");
      assert.equal(lumine.commands.canDispatch(button, "core:move-down"), false);
      await lumine.commands.dispatch(button, "core:move-down");
      assert.equal(reveal.mock.callCount(), 1);
    } finally {
      filler.remove();
      if (style === null) element.removeAttribute("style");
      else element.setAttribute("style", style);
    }
  });

  it("releases its scroll navigation binding when the view is closed", async () => {
    const element = deprecationCopView.element;
    assert.equal(lumine.scrollbars.navigationBindings.has(element), true);
    await lumine.workspace.paneForItem(deprecationCopView).destroyItem(deprecationCopView, true);
    assert.equal(lumine.scrollbars.navigationBindings.has(element), false);
  });

  it("skips stack entries which go through node_modules/ files when determining package name", (testContext) => {
    const stack = [
      {
        functionName: "function0",
        location: path.normalize(
          "/Users/user/.lumine/packages/package1/node_modules/legacy-viewslib/space-pen.js:55:66",
        ),
        fileName: path.normalize(
          "/Users/user/.lumine/packages/package1/node_modules/legacy-views/lib/space-pen.js",
        ),
      },
      {
        functionName: "function1",
        location: path.normalize(
          "/Users/user/.lumine/packages/package1/node_modules/legacy-viewslib/space-pen.js:15:16",
        ),
        fileName: path.normalize(
          "/Users/user/.lumine/packages/package1/node_modules/legacy-views/lib/space-pen.js",
        ),
      },
      {
        functionName: "function2",
        location: path.normalize("/Users/user/.lumine/packages/package2/lib/module.js:13:14"),
        fileName: path.normalize("/Users/user/.lumine/packages/package2/lib/module.js"),
      },
    ];

    const packagePathsByPackageName = new Map([
      ["package1", path.normalize("/Users/user/.lumine/packages/package1")],
      ["package2", path.normalize("/Users/user/.lumine/packages/package2")],
    ]);

    testContext.mock.method(
      deprecationCopView,
      "getPackagePathsByPackageName",
      () => packagePathsByPackageName,
    );

    const packageName = deprecationCopView.getPackageName(stack);
    assert.equal(packageName, "package2");
  });

  it("keeps the deprecation report out of the issue URL", () => {
    const deprecation = {
      getMessage: () => "A very long report " + "x".repeat(6000),
    };
    const stack = [{ functionName: "oldCall", location: "package/lib/main.js:1:1" }];
    const report = deprecationCopView.buildIssueReport(deprecation, stack);
    const issueURL = deprecationCopView.buildIssueURL(
      "https://github.com/lumine-code/example",
      "oldCall is deprecated.",
    );
    const parsed = new URL(issueURL);

    assert.ok(report.length > 6000);
    assert.ok(report.includes("package/lib/main.js:1:1"));
    assert.equal(parsed.searchParams.get("title"), "oldCall is deprecated.");
    assert.ok(parsed.searchParams.get("body").includes("paste it here"));
    assert.ok(issueURL.length < 500);
    assert.ok(!issueURL.includes("package%2Flib"));
  });

  it("copies a deprecation report independently", async (testContext) => {
    testContext.mock.method(
      lumine.clipboard,
      "write",
      globalThis.mockResult.value(Promise.resolve()),
    );
    testContext.mock.method(lumine.notifications, "addSuccess", () => {});

    await deprecationCopView.copyIssueReport("full report");

    globalThis.assertCalledWith(lumine.clipboard.write, "full report");
    globalThis.assertCalledWith(
      lumine.notifications.addSuccess,
      "Deprecation report copied to the clipboard.",
    );
  });

  it("warns when a deprecation report cannot be copied", async (testContext) => {
    const error = new Error("clipboard unavailable");
    testContext.mock.method(
      lumine.clipboard,
      "write",
      globalThis.mockResult.value(Promise.reject(error)),
    );
    testContext.mock.method(lumine.notifications, "addWarning", () => {});

    await deprecationCopView.copyIssueReport("full report");

    globalThis.assertCalledWith(
      lumine.notifications.addWarning,
      "Unable to copy the deprecation report.",
      { detail: error.message, persistent: true },
    );
  });

  it("opens an existing issue or the short new-issue URL", async (testContext) => {
    testContext.mock.method(
      lumine.shell,
      "openExternal",
      globalThis.mockResult.value(Promise.resolve()),
    );
    testContext.mock.method(
      deprecationCopView,
      "findSimilarIssue",
      globalThis.mockResult.sequence([
        Promise.resolve({ html_url: "https://github.com/lumine-code/example/issues/1" }),
        Promise.resolve(null),
      ]),
    );
    const newIssueURL = "https://github.com/lumine-code/example/issues/new?title=deprecated";

    await deprecationCopView.openIssueURL(
      "https://github.com/lumine-code/example",
      newIssueURL,
      "deprecated",
    );
    await deprecationCopView.openIssueURL(
      "https://github.com/lumine-code/example",
      newIssueURL,
      "deprecated",
    );

    assert.equal(
      lumine.shell.openExternal.mock.calls[0].arguments[0],
      "https://github.com/lumine-code/example/issues/1",
    );
    assert.equal(lumine.shell.openExternal.mock.calls[1].arguments[0], newIssueURL);
  });

  it("treats an issue-search failure as no matching issue", async (testContext) => {
    testContext.mock.method(
      window,
      "fetch",
      globalThis.mockResult.value(Promise.reject(new Error("offline"))),
    );

    assert.equal(
      await deprecationCopView.findSimilarIssue(
        "https://github.com/lumine-code/example",
        "deprecated",
      ),
      null,
    );
  });

  it("reports a package disable failure", async (testContext) => {
    const error = new Error("deactivation failed");
    testContext.mock.method(
      lumine.packages,
      "disablePackage",
      globalThis.mockResult.value(Promise.reject(error)),
    );
    testContext.mock.method(lumine.notifications, "addError", () => {});

    await deprecationCopView.disablePackage("broken-package");

    globalThis.assertCalledWith(
      lumine.notifications.addError,
      "Unable to disable broken-package.",
      { detail: error.message, persistent: true },
    );
  });
});
