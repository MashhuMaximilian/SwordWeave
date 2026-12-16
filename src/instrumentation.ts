export async function register() {
  if (process.env['NEXT_RUNTIME'] === "nodejs" && (process.env["SW_HOSTING"] === "hetzner" || process.env["SW_ROUTE_USAGE"] === "1")) {
    const { installUsage } = await import("./lib/operations/route-usage");
    installUsage();
  }
}
