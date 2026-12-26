// Keep deliberately deprecated calls local to the test that records them.
exports.saveDeprecations = (grim) => {
  const snapshot = { ...grim.deprecations };
  return () => {
    grim.deprecations = snapshot;
  };
};
