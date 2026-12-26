/** @jsx etch.dom */
const pluralize = require("./pluralize");
const { CompositeDisposable } = require("lumine");
const etch = require("@lumine-code/etch");
const fs = require("node:fs");
const Grim = require("@lumine-code/grim");
const path = require("path");
const { fileURLToPath } = require("node:url");
const restoreCopiedScroll = require("./restore-copied-scroll");

module.exports = class DeprecationCopView {
  static singletonKey = "deprecation-cop:main";

  constructor({ uri, expandedPackages = [], scrollTop = 0 }) {
    this.uri = uri;
    this.expandedPackages = new Set(expandedPackages);
    this.subscriptions = new CompositeDisposable();
    this.subscriptions.add(
      Grim.on("updated", () => {
        etch.update(this);
      }),
      lumine.packages.onDidLoadPackage(() => {
        this.packagePathsByPackageName = null;
      }),
      lumine.packages.onDidUnloadPackage(() => {
        this.packagePathsByPackageName = null;
      }),
    );
    etch.initialize(this);
    restoreCopiedScroll(this, scrollTop);
    this.subscriptions.add(lumine.scrollbars.bindNavigation(this.element, { wheel: true }));
  }

  serialize() {
    return {
      deserializer: this.constructor.name,
      uri: this.getURI(),
      version: 1,
    };
  }

  canCopy() {
    return false;
  }

  getSingletonKey() {
    return DeprecationCopView.singletonKey;
  }

  destroy() {
    if (this.destroyed) return this.destructionPromise;
    this.destroyed = true;
    this.pendingCopyScrollRestore?.dispose();
    this.subscriptions.dispose();
    this.destructionPromise = etch.destroy(this);
    return this.destructionPromise;
  }

  update() {
    return etch.update(this);
  }

  render() {
    return (
      <div
        className="deprecation-cop pane-item native-key-bindings"
        tabIndex="-1"
        attributes={{ "data-scrollbar-kind": "panel" }}
      >
        <div className="panel">
          <div className="padded deprecation-overview">
            <div className="pull-right btn-group">
              <button
                className="btn btn-primary check-for-update"
                onclick={(event) => {
                  event.preventDefault();
                  this.checkForUpdates();
                }}
              >
                Check for Updates
              </button>
            </div>
          </div>

          <div className="panel-heading">
            <span>Deprecated calls</span>
          </div>
          <ul className="list-tree has-collapsable-children">{this.renderDeprecatedCalls()}</ul>
        </div>
      </div>
    );
  }

  renderDeprecatedCalls() {
    const deprecationsByPackageName = this.getDeprecatedCallsByPackageName();
    const packageNames = Object.keys(deprecationsByPackageName);
    if (packageNames.length === 0) {
      return <li className="list-item">No deprecated calls</li>;
    } else {
      return packageNames.sort().map((packageName) => (
        <li
          key={`deprecations:${packageName}`}
          className={`deprecation list-nested-item${this.expandedPackages.has(packageName) ? "" : " collapsed"}`}
          data-package-name={packageName}
        >
          <div
            className="deprecation-info list-item"
            onclick={() => {
              if (!this.expandedPackages.delete(packageName))
                this.expandedPackages.add(packageName);
              etch.updateSync(this);
            }}
          >
            <span className="text-highlight">{packageName || "lumine core"}</span>
            <span>{` (${pluralize(
              deprecationsByPackageName[packageName].length,
              "deprecation",
            )})`}</span>
          </div>

          {this.expandedPackages.has(packageName) && (
            <ul className="list">
              {this.renderPackageActionsIfNeeded(packageName)}
              {deprecationsByPackageName[packageName].map(({ deprecation, stack }) => (
                <li className="list-item deprecation-detail">
                  <span className="text-warning icon icon-alert" />
                  <div
                    className="list-item deprecation-message"
                    innerHTML={lumine.tools.markdown.render(deprecation.getMessage())}
                  />
                  {this.renderIssueActionsIfNeeded(packageName, deprecation, stack)}
                  <div className="stack-trace">
                    {stack.map(({ functionName, fileName, location }) => (
                      <div className="stack-line">
                        <span>{functionName}</span>
                        <span> - </span>
                        <a
                          className="stack-line-location"
                          href={location}
                          onclick={(event) => {
                            event.preventDefault();
                            this.openLocation(location);
                          }}
                        >
                          {this.stackLocationLabel(fileName, location)}
                        </a>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </li>
      ));
    }
  }

  renderPackageActionsIfNeeded(packageName) {
    if (packageName && lumine.packages.getLoadedPackage(packageName)) {
      return (
        <div className="padded">
          <div className="btn-group">
            <button
              className="btn check-for-update"
              onclick={(event) => {
                event.preventDefault();
                this.checkForUpdates();
              }}
            >
              Check for Update
            </button>
            <button
              className="btn disable-package"
              data-package-name={packageName}
              onclick={async (event) => {
                event.preventDefault();
                await this.disablePackage(packageName);
              }}
            >
              Disable Package
            </button>
          </div>
        </div>
      );
    } else {
      return "";
    }
  }

  renderIssueActionsIfNeeded(packageName, deprecation, stack) {
    if (packageName) {
      const repoURL = this.getRepoURL(packageName);
      const issueTitle = `${deprecation.getOriginName()} is deprecated.`;
      const issueURL = this.buildIssueURL(repoURL, issueTitle);
      const issueReport = this.buildIssueReport(deprecation, stack);
      if (!issueURL) return "";
      return (
        <div className="btn-toolbar">
          <button
            className="btn issue-url"
            data-issue-title={issueTitle}
            data-repo-url={repoURL}
            data-issue-url={issueURL}
            onclick={(event) => {
              event.preventDefault();
              this.openIssueURL(repoURL, issueURL, issueTitle);
            }}
          >
            Open Issue
          </button>
          <button
            type="button"
            className="btn icon icon-clippy copy-issue-report"
            title="Copy deprecation report to clipboard"
            aria-label="Copy deprecation report to clipboard"
            onclick={(event) => {
              event.preventDefault();
              this.copyIssueReport(issueReport);
            }}
          />
        </div>
      );
    } else {
      return "";
    }
  }

  buildIssueURL(repoURL, issueTitle) {
    if (!repoURL) return null;
    const issueURL = new URL(`${repoURL.replace(/\/$/, "")}/issues/new`);
    issueURL.searchParams.set("title", issueTitle);
    issueURL.searchParams.set(
      "body",
      "<!-- Copy the deprecation report from Lumine and paste it here. -->",
    );
    return issueURL.href;
  }

  buildIssueReport(deprecation, stack) {
    const stacktrace = stack
      .map(({ functionName, location }) => `${functionName} (${location})`)
      .join("\n");
    return `${deprecation.getMessage()}\n\`\`\`\n${stacktrace}\n\`\`\``;
  }

  stackLocationLabel(fileName, location) {
    if (!fileName || !location.startsWith(`${fileName}:`)) return location;
    let filePath = fileName;
    if (fileName.startsWith("file:")) {
      try {
        filePath = fileURLToPath(fileName);
      } catch {
        return location;
      }
    }
    if (!path.isAbsolute(filePath)) return location;
    const [project, relative] = lumine.project.relativizePath(filePath);
    return project ? relative + location.slice(fileName.length) : location;
  }

  async copyIssueReport(issueReport) {
    try {
      await lumine.clipboard.write(issueReport);
      lumine.notifications.addSuccess("Deprecation report copied to the clipboard.");
    } catch (error) {
      lumine.notifications.addWarning("Unable to copy the deprecation report.", {
        detail: error.message,
        dismissable: true,
      });
    }
  }

  async openIssueURL(repoURL, issueURL, issueTitle) {
    const issue = await this.findSimilarIssue(repoURL, issueTitle);
    try {
      await lumine.shell.openExternal(issue ? issue.html_url : issueURL);
    } catch (error) {
      lumine.notifications.addWarning("Unable to open the issue page.", {
        detail: error.message,
        dismissable: true,
      });
    }
  }

  async findSimilarIssue(repoURL, issueTitle) {
    try {
      const url = "https://api.github.com/search/issues";
      const repo = repoURL.replace(/http(s)?:\/\/(\d+\.)?github.com\//gi, "");
      const query = `${issueTitle} repo:${repo}`;
      const response = await window.fetch(`${url}?q=${encodeURI(query)}&sort=created`, {
        method: "GET",
        headers: {
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
      });
      if (response.ok) {
        const data = await response.json();
        if (data.items) {
          const issues = {};
          for (const issue of data.items) {
            if (issue.title.includes(issueTitle) && !issues[issue.state]) {
              issues[issue.state] = issue;
            }
          }

          return issues.open || issues.closed;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  getRepoURL(packageName) {
    const loadedPackage = lumine.packages.getLoadedPackage(packageName);
    if (loadedPackage && loadedPackage.metadata && loadedPackage.metadata.repository) {
      const url = loadedPackage.metadata.repository.url || loadedPackage.metadata.repository;
      return url.replace(/\.git$/, "");
    } else {
      return null;
    }
  }

  getDeprecatedCallsByPackageName() {
    const deprecatedCalls = Grim.getDeprecations();
    deprecatedCalls.sort((a, b) => b.getCallCount() - a.getCallCount());
    const deprecatedCallsByPackageName = {};
    for (const deprecation of deprecatedCalls) {
      const stacks = deprecation.getStacks();
      stacks.sort((a, b) => b.callCount - a.callCount);
      for (const stack of stacks) {
        let packageName;
        if (stack.metadata && stack.metadata.packageName) {
          packageName = stack.metadata.packageName;
        } else {
          packageName = (this.getPackageName(stack) || "").toLowerCase();
        }

        deprecatedCallsByPackageName[packageName] = deprecatedCallsByPackageName[packageName] || [];
        deprecatedCallsByPackageName[packageName].push({ deprecation, stack });
      }
    }
    return deprecatedCallsByPackageName;
  }

  getPackageName(stack) {
    let packagePaths;
    for (let i = 1; i < stack.length; i++) {
      const { fileName } = stack[i];

      // Empty when it was run from the dev console
      if (!fileName) {
        return null;
      }

      // Continue to next stack entry if call is in node_modules
      if (fileName.includes(`${path.sep}node_modules${path.sep}`)) {
        continue;
      }

      packagePaths ??= this.getPackagePathsByPackageName();
      for (const [packageName, packagePath] of packagePaths) {
        const relativePath = path.relative(packagePath, fileName);
        if (
          relativePath !== ".." &&
          !relativePath.startsWith(`..${path.sep}`) &&
          !path.isAbsolute(relativePath)
        ) {
          return packageName;
        }
      }

      if (lumine.getUserInitScriptPath() === fileName) {
        return `Your local ${path.basename(fileName)} file`;
      }
    }

    return null;
  }

  getPackagePathsByPackageName() {
    if (this.packagePathsByPackageName) return this.packagePathsByPackageName;

    // Stack frames use real paths. Resolve each installed copy once until
    // a package load or unload invalidates this view's attribution cache.
    const roots = lumine.packages
      .getPackageDirPaths()
      .map((root) => path.normalize(root + path.sep));
    const paths = new Map();
    for (const pack of lumine.packages.getLoadedPackages()) {
      let directory = pack.path;
      if (roots.some((root) => directory.startsWith(root))) {
        try {
          // The native resolver expands Windows 8.3 names in junction targets,
          // matching the long paths reported by filesystem-backed stack frames.
          directory = fs.realpathSync.native(directory);
        } catch {
          // A package can disappear while the report still has its stack.
        }
      }
      paths.set(pack.name, directory);
    }
    this.packagePathsByPackageName = paths;
    return paths;
  }

  checkForUpdates() {
    lumine.workspace.open("lumine://config/updates");
  }

  async disablePackage(packageName) {
    if (!packageName) return;

    try {
      await lumine.packages.disablePackage(packageName);
    } catch (error) {
      lumine.notifications.addError(`Unable to disable ${packageName}.`, {
        detail: error.message,
        dismissable: true,
      });
    }
  }

  openLocation(location) {
    let pathToOpen = location.replace("file://", "");
    if (process.platform === "win32") {
      pathToOpen = pathToOpen.replace(/^\//, "");
    }
    lumine.application.openWindow({ pathsToOpen: [pathToOpen] });
  }

  getURI() {
    return this.uri;
  }

  getTitle() {
    return "Deprecation Cop";
  }

  getIconName() {
    return "alert";
  }
};
