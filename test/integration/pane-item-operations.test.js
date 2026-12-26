const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("deprecation-cop singleton pane operations", () => {
  let source;

  beforeEach(async () => {
    lumine.config.set("about.showOnStartup", false);
    await lumine.packages.activatePackage("deprecation-cop");
    globalThis.attachToDOM(lumine.workspace.getElement());
    source = await lumine.workspace.open("lumine://deprecation-cop");
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("deprecation-cop");
  });

  it("silently skips copy and split-copy while preserving layout, pending state and focus", async (t) => {
    const pane = lumine.workspace.paneForItem(source);
    pane.setPendingItem(source);
    const panes = lumine.workspace.getPanes();
    const warnings = t.mock.method(lumine.notifications, "addWarning", () => {});
    const errors = t.mock.method(lumine.notifications, "addError", () => {});
    assert.equal(source.canCopy(), false);
    assert.equal(await lumine.workspace.copyPaneItem(source, { splitDirection: "right" }), null);
    for (const direction of ["up", "down", "left", "right"]) {
      await lumine.commands.dispatch(source.element, "pane:copy-active-item-" + direction);
      await lumine.commands.dispatch(
        source.element,
        "pane:split-" + direction + "-and-copy-active-item",
      );
    }
    assert.deepEqual(lumine.workspace.getPanes(), panes);
    assert.equal(lumine.workspace.getActivePane(), pane);
    assert.equal(pane.getPendingItem(), source);
    assert.equal(warnings.mock.callCount(), 0);
    assert.equal(errors.mock.callCount(), 0);
  });

  it("selects and closes only the owned singleton when another tab has the same URI", async (t) => {
    const pane = lumine.workspace.paneForItem(source);
    const peer = document.createElement("div");
    const uri = source.getURI();
    peer.getURI = () => uri;
    pane.addItem(peer, { index: 0 });
    pane.activateItem(peer);
    await lumine.commands.dispatch(lumine.workspace.getElement(), "deprecation-cop:view");
    assert.equal(pane.getActiveItem(), source);
    const destroy = t.mock.method(source, "destroy");
    await lumine.packages.deactivatePackage("deprecation-cop");
    assert.equal(destroy.mock.callCount(), 1);
    assert.equal(lumine.workspace.paneForItem(peer), pane);
    assert.equal(lumine.workspace.paneForItem(source), undefined);
  });

  it("moves the same live view, reopens its existing resource and releases its key on unload", async (t) => {
    const root = lumine.views.getView(source);
    const moved = await lumine.workspace.movePaneItem(source, { splitDirection: "right" });
    assert.equal(moved.item, source);
    assert.equal(lumine.views.getView(source), root);
    const count = lumine.workspace.getPanes().length;
    const main = lumine.packages.getActivePackage("deprecation-cop").mainModule;
    const create = t.mock.method(main, "deserializeDeprecationCopView");
    const reopened = await lumine.workspace.open("lumine://deprecation-cop", { split: "down" });
    assert.equal(reopened, source);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(lumine.workspace.getPanes().length, count);
    const key = source.getSingletonKey();
    await lumine.packages.deactivatePackage("deprecation-cop");
    assert.equal(lumine.workspace.getPaneItemForSingletonKey(key), undefined);
    await lumine.packages.activatePackage("deprecation-cop");
    const replacement = await lumine.workspace.open("lumine://deprecation-cop");
    assert.notEqual(replacement, source);
    assert.equal(replacement.getSingletonKey(), key);
  });
});
