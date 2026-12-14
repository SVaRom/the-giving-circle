import { requestExchange } from "./api.js";

const getElement = (id) => document.getElementById(id);
let busy = false;
function showError(message) {
  getElement("error").textContent = message;
  getElement("error").hidden = false;
}
function resetFamily() {
  getElement("family-wrap").hidden = true;
  getElement("family").required = false;
  getElement("family").replaceChildren(new Option("Selecciona tu familia", ""));
  getElement("confirmation").hidden = true;
}
getElement("name").addEventListener("input", () => {
  resetFamily();
  getElement("error").hidden = true;
});
getElement("family").addEventListener("change", () => {
  getElement("error").hidden = true;
  getElement("confirmation").textContent =
    `${getElement("name").value} · ${getElement("family").value}`;
  getElement("confirmation").hidden = !getElement("family").value;
});
getElement("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  getElement("name").disabled = true;
  getElement("family").disabled = true;
  getElement("submit").disabled = true;
  getElement("error").hidden = true;
  getElement("submit").textContent = "Abriendo tu sorpresa…";
  try {
    const data = await requestExchange("consultar", {
      name: getElement("name").value,
      family: getElement("family-wrap").hidden
        ? ""
        : getElement("family").value,
    });
    if (data.status === "family") {
      resetFamily();
      for (const f of data.families) getElement("family").add(new Option(f, f));
      getElement("family-wrap").hidden = false;
      getElement("family").required = true;
      getElement("family").focus();
      return;
    }
    getElement("greeting").textContent =
      `${data.person.name}, esta es tu sorpresa`;
    getElement("recipient").textContent = data.recipient.name;
    getElement("recipient-family").textContent =
      `Familia ${data.recipient.family}`;
    getElement("selection").hidden = true;
    getElement("result").hidden = false;
    getElement("back").focus();
  } catch (e) {
    showError(e.message);
  } finally {
    busy = false;
    getElement("name").disabled = false;
    getElement("family").disabled = false;
    getElement("submit").disabled = false;
    getElement("submit").textContent = "Ver quién me tocó";
  }
});
getElement("back").addEventListener("click", () => {
  getElement("result").hidden = true;
  getElement("selection").hidden = false;
  getElement("recipient").textContent = "";
  getElement("recipient-family").textContent = "";
  getElement("name").value = "";
  resetFamily();
  getElement("name").focus();
});
async function initialize() {
  try {
    const data = await requestExchange("info");
    getElement("name").disabled = false;
    getElement("submit").disabled = false;
    if (data.mode === "pruebas") {
      getElement("mode").textContent = "Modo de prueba";
      document.title = "PRUEBAS · Intercambio Vargas";
    }
  } catch (e) {
    showError(e.message);
  }
}
initialize();
