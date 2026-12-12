describe("deprecation-cop singleton pane operations", () => {
  let source;

  beforeEach(async () => {
    lumine.config.set("about.showOnStartup", false);
    await lumine.packages.activatePackage("deprecation-cop");
    jasmine.attachToDOM(lumine.workspace.getElement());
    source = await lumine.workspace.open("lumine://deprecation-cop");
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("deprecation-cop");
  });

  it("silently skips copy and split-copy while preserving layout, pending state and focus", async () => {
    const pane = lumine.workspace.paneForItem(source);
    pane.setPendingItem(source);
    const panes = lumine.workspace.getPanes();
    const warnings = spyOn(lumine.notifications, "addWarning");
    const errors = spyOn(lumine.notifications, "addError");
    expect(source.canCopy()).toBe(false);
    expect(await lumine.workspace.copyPaneItem(source, { splitDirection: "right" })).toBeNull();
    for (const direction of ["up", "down", "left", "right"]) {
      await lumine.commands.dispatch(source.element, "pane:copy-active-item-" + direction);
      await lumine.commands.dispatch(
        source.element,
        "pane:split-" + direction + "-and-copy-active-item",
      );
    }
    expect(lumine.workspace.getPanes()).toEqual(panes);
    expect(lumine.workspace.getActivePane()).toBe(pane);
    expect(pane.getPendingItem()).toBe(source);
    expect(warnings).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it("selects and closes only the owned singleton when another tab has the same URI", async () => {
    const pane = lumine.workspace.paneForItem(source);
    const peer = document.createElement("div");
    const uri = source.getURI();
    peer.getURI = () => uri;
    pane.addItem(peer, { index: 0 });
    pane.activateItem(peer);
    await lumine.commands.dispatch(lumine.workspace.getElement(), "deprecation-cop:view");
    expect(pane.getActiveItem()).toBe(source);
    const destroy = spyOn(source, "destroy").and.callThrough();
    await lumine.packages.deactivatePackage("deprecation-cop");
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(lumine.workspace.paneForItem(peer)).toBe(pane);
    expect(lumine.workspace.paneForItem(source)).toBeUndefined();
  });

  it("moves the same live view, reopens its existing resource and releases its key on unload", async () => {
    const root = lumine.views.getView(source);
    const moved = await lumine.workspace.movePaneItem(source, { splitDirection: "right" });
    expect(moved.item).toBe(source);
    expect(lumine.views.getView(source)).toBe(root);
    const count = lumine.workspace.getPanes().length;
    const main = lumine.packages.getActivePackage("deprecation-cop").mainModule;
    const create = spyOn(main, "deserializeDeprecationCopView").and.callThrough();
    const reopened = await lumine.workspace.open("lumine://deprecation-cop", { split: "down" });
    expect(reopened).toBe(source);
    expect(create).not.toHaveBeenCalled();
    expect(lumine.workspace.getPanes().length).toBe(count);
    const key = source.getSingletonKey();
    await lumine.packages.deactivatePackage("deprecation-cop");
    expect(lumine.workspace.getPaneItemForSingletonKey(key)).toBeUndefined();
    await lumine.packages.activatePackage("deprecation-cop");
    const replacement = await lumine.workspace.open("lumine://deprecation-cop");
    expect(replacement).not.toBe(source);
    expect(replacement.getSingletonKey()).toBe(key);
  });
});
