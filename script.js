const API = "https://doce-encanto-api.site-marketing-ads2026.workers.dev";
const $ = id => document.getElementById(id);
let token = "", employee = null, ingredients = [], products = [], movements = [], sessionStartedAt = null;
let employeeAutoRefreshTimer = null, employeeRefreshInProgress = false;
function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  return fetch(`${API}${path}`, { ...options, headers }).then(async r => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Erro HTTP ${r.status}`);
    return d;
  });
}
function esc(v) { return String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function money(v) { return Number(v || 0).toLocaleString("pt-BR", {style:"currency",currency:"BRL"}); }
function fmtQty(v) {
  return Number(v || 0).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
}
function normalizeUnit(value) {
  const u = String(value || "un").trim().toLowerCase().replace(/\./g, "");
  if (["kg","quilo","quilos","quilograma","quilogramas"].includes(u)) return "kg";
  if (["g","gr","grama","gramas"].includes(u)) return "g";
  if (["l","litro","litros"].includes(u)) return "L";
  if (["ml","mililitro","mililitros"].includes(u)) return "ml";
  return "un";
}
function itemAvailableLabel(x) {
  if (x.kind !== "ingredient") return `${fmtQty(x.stock)} ${x.stockUnit || "un."}`;
  const packages = Number(x.stock || 0);
  const packQty = Number(x.packQty || 1);
  const unit = normalizeUnit(x.baseUnit);
  return `${fmtQty(packages * packQty)} ${unit} (${fmtQty(packages)} ${x.packName || "embalagem"}(s))`;
}
function itemLabel(x) {
  return x.kind === "ingredient"
    ? `${x.name} — ${x.packName || "embalagem"} de ${fmtQty(x.packQty || 1)} ${normalizeUnit(x.baseUnit)}`
    : x.name;
}
function updateIngredientUnitOptions() {
  const select = $("ingredientUnit");
  const selected = ingredients.find(x => String(x.id) === $("ingredientSelect").value);
  if (!selected) {
    select.innerHTML = '<option value="package">Embalagem</option>';
    return;
  }
  const base = normalizeUnit(selected.baseUnit);
  const compatible = base === "kg" ? ["kg", "g"]
    : base === "g" ? ["g", "kg"]
    : base === "L" ? ["L", "ml"]
    : base === "ml" ? ["ml", "L"]
    : ["un"];
  select.innerHTML = [
    `<option value="package">Embalagem (${esc(selected.packName || "unidade")})</option>`,
    ...compatible.map(unit => `<option value="${unit}">${unit}</option>`)
  ].join("");
  select.value = base;
}
function fillSelect(id, list) {
  const previousValue = $(id).value;
  $(id).innerHTML = list.map(x => `<option value="${esc(x.id)}">${esc(itemLabel(x))} · saldo ${esc(itemAvailableLabel(x))}</option>`).join("") || '<option value="">Nenhum item disponível</option>';
  if (list.some(x => String(x.id) === previousValue)) $(id).value = previousValue;
}
function balances(id, list) {
  $(id).innerHTML = list.map(x => `<div class="balance"><span><b>${esc(x.name)}</b><small>${x.kind === "ingredient" ? `${esc(x.packName || "Embalagem")} · ${fmtQty(x.packQty || 1)} ${normalizeUnit(x.baseUnit)} por embalagem` : "Produto pronto"}</small></span><strong>${esc(itemAvailableLabel(x))}</strong></div>`).join("") || '<p class="muted">Nenhum item cadastrado no catálogo.</p>';
}
function renderHistory() {
  const filter = $("historyFilter").value;
  const rows = movements.filter(m => filter === "all" || m.item_type === filter);
  $("historyRows").innerHTML = rows.map(m => {
    const ingredient = m.item_type === "ingredient"
      ? ingredients.find(x => String(x.id) === String(m.item_id))
      : null;
    const quantityLabel = ingredient
      ? `${fmtQty(Number(m.quantity) * Number(ingredient.packQty || 1))} ${normalizeUnit(ingredient.baseUnit)} <small>(${fmtQty(m.quantity)} embalagem(ns))</small>`
      : `${fmtQty(m.quantity)} un.`;
    return `<tr><td>${new Date(m.created_at).toLocaleString("pt-BR")}</td><td>${m.item_type === "ingredient" ? "Matéria-prima" : "Produto final"}</td><td>${esc(m.item_name || m.item_id)}</td><td><span class="tag">${m.direction === "in" ? "Entrada" : "Saída"}</span></td><td>${quantityLabel}</td><td>${esc(m.employee_name || employee?.name || "—")}</td><td>${esc(m.notes || "—")}</td></tr>`;
  }).join("") || '<tr><td colspan="7">Nenhuma movimentação registrada.</td></tr>';
}
function render() {
  fillSelect("ingredientSelect", ingredients); fillSelect("productSelect", products); updateIngredientUnitOptions();
  balances("ingredientBalances", ingredients); balances("productBalances", products);
  $("ingredientCount").textContent = ingredients.length; $("productCount").textContent = products.length;
  $("movementCount").textContent = movements.length; renderHistory();
}
async function loadData() {
  const [catalog, history] = await Promise.all([api("/api/employee/catalog"), api("/api/stock/movements")]);
  ingredients = (catalog.ingredients || []).map(x => ({...x,kind:"ingredient"}));
  products = (catalog.products || []).map(x => ({...x,kind:"product"}));
  movements = history.movements || []; render();
}
// Atualiza catálogo, saldos e histórico sem atualizar a página inteira.
async function refreshEmployeeInBackground() {
  if (!token || employeeRefreshInProgress || document.hidden) return;
  employeeRefreshInProgress = true;
  try {
    await loadData();
  } catch (error) {
    console.warn("Falha na atualização automática dos Funcionários:", error);
  } finally {
    employeeRefreshInProgress = false;
  }
}
function startEmployeeAutoRefresh() {
  if (employeeAutoRefreshTimer) clearInterval(employeeAutoRefreshTimer);
  employeeAutoRefreshTimer = setInterval(refreshEmployeeInBackground, 20000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshEmployeeInBackground();
  });
  window.addEventListener("focus", refreshEmployeeInBackground);
}

document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => {
  document.querySelectorAll(".tab").forEach(x => x.classList.remove("active"));
  document.querySelectorAll(".tab-panel").forEach(x => x.classList.remove("active"));
  b.classList.add("active"); $("tab-" + b.dataset.tab).classList.add("active");
});
function submitMovement(formId, feedbackId, kind) {
  $(formId).onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    const qty = Number(d.qty), feedback = $(feedbackId), button = e.target.querySelector('button[type="submit"],button:not([type])');
    feedback.className = "feedback"; feedback.textContent = "Registrando...";
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100000000) {
      feedback.classList.add("error"); feedback.textContent = "Informe uma quantidade maior que zero."; return;
    }
    if (kind === "product" && !Number.isSafeInteger(qty)) {
      feedback.classList.add("error"); feedback.textContent = "Produtos finais devem ser movimentados em unidades inteiras."; return;
    }
    if (button) button.disabled = true;
    try {
      const fingerprint = JSON.stringify({
        kind, itemId:d.itemId, direction:d.type, quantity:qty,
        unit:kind === "ingredient" ? (d.unit || "package") : "un",
        note:d.note || ""
      });
      const pendingKey = `doceEncantoPendingMovement:${kind}`;
      let movementId = e.target.dataset.movementId || "";
      if (!movementId) {
        try {
          const pending = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
          if (pending?.fingerprint === fingerprint && pending?.id) movementId = pending.id;
        } catch {}
      }
      if (!movementId) movementId = crypto.randomUUID();
      e.target.dataset.movementId = movementId;
      try { sessionStorage.setItem(pendingKey, JSON.stringify({ id:movementId, fingerprint })); } catch {}
      const result = await api("/api/stock/movements", {method:"POST",body:JSON.stringify({
        item_type:kind,
        item_id:d.itemId,
        direction:d.type === "entrada" ? "in" : "out",
        quantity:qty,
        unit:kind === "ingredient" ? (d.unit || "package") : "un",
        movement_id:movementId,
        notes:d.note || ""
      })});
      feedback.classList.add("success");
      if (kind === "product" && d.type === "entrada") {
        feedback.textContent = `Produção registrada! ${qty} unidade(s). Custo total estimado: ${money(result.cost?.total)} · Custo por unidade: ${money(result.cost?.perUnit)}. Matérias-primas baixadas automaticamente.`;
      } else feedback.textContent = result.duplicate ? "Esta movimentação já havia sido registrada." : "Movimentação registrada com sucesso.";
      delete e.target.dataset.movementId;
      try { sessionStorage.removeItem(pendingKey); } catch {}
      e.target.reset();
      if (kind === "ingredient") updateIngredientUnitOptions();
      await loadData();
    } catch (err) {
      feedback.classList.add("error"); feedback.textContent = err.message;
    } finally { if (button) button.disabled = false; }
  };
}
submitMovement("ingredientForm", "ingredientFeedback", "ingredient");
submitMovement("productForm", "productFeedback", "product");
$("historyFilter").onchange = renderHistory;
$("ingredientSelect").addEventListener("change", updateIngredientUnitOptions);

const gate = document.createElement("section"); gate.className = "employee-auth-gate";
gate.innerHTML = `<form class="employee-auth-card" id="employeeLogin"><div class="brand">Doce Encanto</div><p>ÁREA OPERACIONAL</p><h1>Entrar</h1><label>Usuário<input name="username" autocomplete="username" required></label><label>Senha<input name="password" type="password" autocomplete="current-password" required></label><p id="loginError" role="alert"></p><button class="btn" type="submit">Acessar</button></form>`;
document.body.append(gate);
$("employeeLogin").onsubmit = async e => {
  e.preventDefault(); const btn = e.target.querySelector("button"); btn.disabled = true; $("loginError").textContent = "";
  try {
    const data = await fetch(`${API}/api/employees/login`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:e.target.elements.username.value,password:e.target.elements.password.value})}).then(async r => {const d=await r.json();if(!r.ok)throw new Error(d.error||"Falha no login");return d;});
    token=data.token;employee=data.employee;sessionStartedAt=data.session?.loginAt||new Date().toISOString();
    $("employeeName").value=employee.name;$("employeeName").readOnly=true;gate.remove();$("sessionPanel").hidden=false;
    $("sessionStatus").textContent=`Entrada registrada — ${employee.name}`;
    $("sessionStarted").textContent=`Início da sessão: ${new Date(sessionStartedAt).toLocaleString("pt-BR")}`;
    await loadData();
    startEmployeeAutoRefresh();
  } catch(err) { $("loginError").textContent=err.message; } finally { btn.disabled=false; }
};
$("logoutButton").onclick = async () => {
  const button=$("logoutButton"); if(!token)return;
  if(!confirm("Deseja registrar sua saída e encerrar a sessão?"))return;
  button.disabled=true;button.textContent="Registrando saída...";
  try { await api("/api/employee/logout",{method:"POST"});token="";employee=null;if(employeeAutoRefreshTimer)clearInterval(employeeAutoRefreshTimer);location.reload(); }
  catch(error){alert(error.message||"Não foi possível registrar a saída.");button.disabled=false;button.textContent="Registrar saída e sair";}
};


// Registra a saída também quando o funcionário fecha ou atualiza a página.
// sendBeacon envia o token no corpo porque não permite cabeçalho Authorization.
window.addEventListener("pagehide", () => {
  if (!token || !navigator.sendBeacon) return;
  const payload = new Blob(
    [JSON.stringify({ token })],
    { type: "text/plain;charset=UTF-8" }
  );
  navigator.sendBeacon(`${API}/api/employee/logout`, payload);
  token = "";
});
