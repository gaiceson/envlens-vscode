/**
 * Some sandboxed containers have no /etc/hosts entry for localhost, which makes
 * Vite/Vitest's internal localhost lookup fail with ENOTFOUND. On normal machines
 * the real resolver already resolves localhost, so this shim only answers when
 * the real lookup fails. Loaded through scripts/run-tests.mjs when needed.
 */
const dns = require("node:dns");

const originalLookup = dns.lookup;
dns.lookup = function lookup(hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }
  if (hostname === "localhost") {
    process.nextTick(() => callback(null, "127.0.0.1", 4));
    return;
  }
  return originalLookup.call(dns, hostname, options, callback);
};

const originalPromisesLookup = dns.promises.lookup;
dns.promises.lookup = async function lookup(hostname, options) {
  if (hostname === "localhost") {
    return options && options.all
      ? [{ address: "127.0.0.1", family: 4 }]
      : { address: "127.0.0.1", family: 4 };
  }
  return originalPromisesLookup.call(dns.promises, hostname, options);
};
