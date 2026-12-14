import { appConfig } from "./config.js";

export async function requestExchange(
  action,
  payload = {},
  endpoint = appConfig.appsScriptUrl,
) {
  const isRemote = Boolean(endpoint);
  const requestBody = isRemote
    ? { action, ...payload, requestId: crypto.randomUUID() }
    : payload;
  const response = await fetch(isRemote ? endpoint : `/api/${action}`, {
    method: action === "info" && !isRemote ? "GET" : "POST",
    ...(action === "info" && !isRemote
      ? {}
      : {
          headers: {
            "Content-Type": isRemote
              ? "text/plain;charset=UTF-8"
              : "application/json",
          },
          body: JSON.stringify(requestBody),
        }),
    signal: AbortSignal.timeout(30000),
    credentials: "omit",
    redirect: "follow",
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(
      "No pudimos conectar con el intercambio. Intenta de nuevo en unos momentos.",
    );
  }
  if (!response.ok || result.error)
    throw new Error(result.error || "No pudimos consultar el resultado.");
  return result;
}
