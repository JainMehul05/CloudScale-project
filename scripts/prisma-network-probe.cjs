const dns = require("node:dns").promises;

const [commit, target] = process.argv.slice(2);
const base = "https://binaries.prisma.sh/all_commits/" + commit + "/" + target + "/";
const errorCode = error => error.cause?.code ?? error.code ?? error.name;
const proxyVariables = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"];
console.log("Proxy variable names present:", proxyVariables.filter(name => process.env[name]).join(", ") || "none");

(async () => {
  try {
    const records = await dns.lookup("binaries.prisma.sh", { all: true });
    console.log("DNS: resolved", records.map(record => "IPv" + record.family).join(", "));
  } catch (error) {
    console.log("DNS:", errorCode(error));
  }

  for (const engine of ["schema-engine.gz", "libquery_engine.so.node.gz"]) {
    for (const [method, object] of [["GET", engine + ".sha256"], ["HEAD", engine]]) {
      try {
        const response = await fetch(base + object, { method, signal: AbortSignal.timeout(12000) });
        const validChecksum = method !== "GET" || (response.ok && /^[a-f0-9]{64}$/i.test((await response.text()).trim().split(/\s+/, 1)[0]));
        console.log(method, object, "HTTP", response.status, validChecksum ? "" : "invalid checksum response");
        if (!response.ok || !validChecksum) process.exitCode = 1;
      } catch (error) {
        console.log(method, object, errorCode(error));
        process.exitCode = 1;
      }
    }
  }
})();
