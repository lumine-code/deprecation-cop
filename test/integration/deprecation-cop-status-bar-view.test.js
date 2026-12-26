const { saveDeprecations } = require("../../spec/helpers/deprecations");
let resetDeprecations;
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const windowService = require("../../spec/helpers/window-service");
const { createRequire } = require("node:module");
const path = require("node:path");
const Grim = require("@lumine-code/grim");

describe("DeprecationCopStatusBarView", () => {
  let [deprecatedMethod, statusBarView, workspaceElement] = [];

  beforeEach(async () => {
    resetDeprecations = saveDeprecations(Grim);

    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    await lumine.packages.activatePackage("status-bar");
    await lumine.packages.activatePackage("deprecation-cop");

    await conditionPromise(
      () => (statusBarView = workspaceElement.querySelector(".deprecation-cop-status")),
    );
  });

  afterEach(() => resetDeprecations());

  it("adds the status bar view when activated", () => {
    assert.ok(statusBarView instanceof HTMLElement);
    assert.equal(statusBarView.textContent, "0 deprecations");
    const style = getComputedStyle(statusBarView);
    assert.equal(
      style.display === "none" || style.visibility !== "visible" || statusBarView.hidden,
      true,
    );
  });

  it("exposes its report in the context menu without executing a right-click", (testContext) => {
    const menu = lumine.contextMenu.templateForElement(statusBarView);
    assert.deepEqual(
      menu.map((item) => item.command),
      ["deprecation-cop:view"],
    );
    const [tooltip] = lumine.tooltips.findTooltips(statusBarView);
    assert.equal(tooltip.options.keyBindingCommand, "deprecation-cop:view");
    assert.equal(tooltip.options.keyBindingExtra, undefined);
    const dispatch = testContext.mock.method(lumine.commands, "dispatch", () => {});
    statusBarView.dispatchEvent(new MouseEvent("click", { button: 2 }));
    assert.equal(dispatch.mock.callCount(), 0);
    statusBarView.click();
    assert.ok(
      ((calls, expected) => calls.some((call) => isDeepStrictEqual(call.arguments, expected)))(
        dispatch.mock.calls,
        [lumine.workspace.getElement(), menu[0].command],
      ),
    );
  });

  it("increments when there are deprecated methods", () => {
    deprecatedMethod = () => Grim.deprecate("This isn't used");
    const anotherDeprecatedMethod = () => Grim.deprecate("This either");
    assert.equal(statusBarView.style.display, "none");
    assert.ok(statusBarView.offsetHeight === 0);

    deprecatedMethod();
    assert.equal(statusBarView.textContent, "1 deprecation");
    assert.ok(statusBarView.offsetHeight > 0);

    deprecatedMethod();
    assert.equal(statusBarView.textContent, "2 deprecations");
    assert.ok(statusBarView.offsetHeight > 0);

    anotherDeprecatedMethod();
    assert.equal(statusBarView.textContent, "3 deprecations");
    assert.ok(statusBarView.offsetHeight > 0);
  });

  it("opens deprecation cop tab when clicked", async () => {
    // Package unload evicts the package's module tree. Resolve the constructor
    // from the active generation instead of retaining the pre-activation one.
    const pack = lumine.packages.getActivePackage("deprecation-cop");
    const requireActive = createRequire(path.join(pack.path, "package.json"));
    const DeprecationCopView = requireActive("./lib/deprecation-cop-view");
    assert.ok(!(lumine.workspace.getActivePane().getActiveItem() instanceof HTMLElement));

    await new Promise((done) => {
      lumine.workspace.onDidOpen(function ({ item }) {
        assert.equal(item instanceof DeprecationCopView, true);
        done();
      });
      statusBarView.click();
    });
  });

  it("removes the real tooltip registration when the package deactivates", async () => {
    const element = statusBarView;
    assert.equal(lumine.tooltips.findTooltips(element).length, 1);
    await lumine.packages.deactivatePackage("deprecation-cop");
    assert.deepEqual(lumine.tooltips.findTooltips(element), []);
    assert.equal(element.isConnected, false);
  });

  it("removes the tooltip when its status-bar service edge is disposed", async () => {
    const main = lumine.packages.getActivePackage("deprecation-cop").mainModule;
    const StatusBarView =
      lumine.packages.getActivePackage("status-bar").mainModule.statusBar.constructor;
    const bar = new StatusBarView();
    const hub = new lumine.packages.serviceHub.constructor();
    const consumer = hub.consume("status-bar", "^2.0.0", (provider) =>
      main.consumeStatusBar(provider),
    );
    const provider = hub.provide("status-bar", "2.0.0", windowService(bar));
    await Promise.resolve();
    await Promise.resolve();
    const element = bar.getRightTiles()[0].getItem().element;
    assert.equal(lumine.tooltips.findTooltips(element).length, 1);
    provider.dispose();
    assert.ok(bar.getRightTiles().length === 0);
    assert.deepEqual(lumine.tooltips.findTooltips(element), []);
    consumer.dispose();
    bar.destroy();
  });

  it("does not re-register a tooltip after a destroyed view receives an update", async () => {
    const StatusView = require("../../lib/deprecation-cop-status-bar-view");
    const view = new StatusView();
    await Promise.resolve();
    view.destroy();
    view.lastLength = null;
    view.update();
    assert.deepEqual(lumine.tooltips.findTooltips(view.element), []);
    view.toolTipDisposable?.dispose();
  });

  it("does not register a tooltip if destroyed before its deferred initialization", async () => {
    const StatusView = require("../../lib/deprecation-cop-status-bar-view");
    const view = new StatusView();
    view.destroy();
    await Promise.resolve();
    assert.deepEqual(lumine.tooltips.findTooltips(view.element), []);
  });
});
