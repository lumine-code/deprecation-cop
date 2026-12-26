const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");

describe("DeprecationCop", () => {
  let activationPromise, workspaceElement;

  beforeEach(() => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    activationPromise = lumine.packages.activatePackage("deprecation-cop");
    assert.equal(lumine.workspace.getActivePane().getActiveItem(), undefined);
  });

  describe("when the deprecation-cop:view event is triggered", () =>
    it("displays the deprecation cop pane", async () => {
      lumine.commands.dispatch(workspaceElement, "deprecation-cop:view");

      await activationPromise;

      let deprecationCopView = null;
      await conditionPromise(
        () => (deprecationCopView = lumine.workspace.getActivePane().getActiveItem()),
      );

      const DeprecationCopView = require("../../lib/deprecation-cop-view");
      assert.ok(deprecationCopView instanceof DeprecationCopView);
    }));

  describe("deactivating the package", () =>
    it("removes the deprecation cop pane item", async () => {
      lumine.commands.dispatch(workspaceElement, "deprecation-cop:view");

      await activationPromise;

      await conditionPromise(
        () => lumine.workspace.getActivePaneItem()?.getURI?.() === "lumine://deprecation-cop",
        "the report to open before deactivation",
      );
      const report = lumine.workspace.getActivePaneItem();
      await lumine.packages.deactivatePackage("deprecation-cop");

      assert.equal(lumine.workspace.paneForItem(report), undefined);
    }));
});
