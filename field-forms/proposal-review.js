(() => {
  "use strict";
  const key = "osoul.pm.proposal.v1";
  const t = (ar, en) => document.documentElement.lang.startsWith("en") ? en : ar;
  const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

  function current() {
    if (new URL(location.href).searchParams.get("proposal") !== "review") return null;
    try {
      const proposal = JSON.parse(sessionStorage.getItem(key));
      const age = Date.now() - proposal.createdAt;
      if (!Number.isFinite(age) || age < 0 || age > 30 * 60 * 1000) {
        sessionStorage.removeItem(key);
        return null;
      }
      const date = new Date(proposal.due + "T00:00:00Z");
      if (!uuid.test(proposal.siteId) || typeof proposal.sourceKey !== "string" || !proposal.sourceKey.trim() ||
          proposal.sourceKey.length > 180 || typeof proposal.task !== "string" || proposal.task.trim().length < 2 ||
          proposal.task.length > 300 || !Number.isInteger(proposal.count) || proposal.count < 1 || proposal.count > 1000 ||
          !["days","weeks","months","years"].includes(proposal.unit) || !/^\d{4}-\d{2}-\d{2}$/.test(proposal.due) ||
          !Number.isFinite(date.getTime()) || !date.toISOString().startsWith(proposal.due)) return null;
      return proposal;
    } catch { return null; }
  }

  // RFC 9562 custom UUIDv8: stable across retries and later proposed occurrences of the same service.
  async function planId(site, asset, service) {
    const data = new TextEncoder().encode(JSON.stringify(["osoul-field-plan-v1",site,asset,service]));
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256",data)).slice(0,16);
    bytes[6] = (bytes[6] & 15) | 128;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes,b => b.toString(16).padStart(2,"0")).join("");
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
  }
  function note(container, content) {
    const info = document.createElement("p");
    info.setAttribute("role","status");
    info.textContent = content;
    container.append(info);
    return info;
  }
  function notice(container, board, site, openAsset) {
    const proposal = current();
    if (!proposal) {
      if (new URL(location.href).searchParams.get("proposal") === "review")
        note(container,t("مقترح الزيارة غير متاح أو انتهت صلاحيته. افتحه مجددًا من لوحة العقود.","This visit proposal is unavailable or expired. Reopen it from the agreements dashboard."));
      return;
    }
    if (proposal.siteId !== site) {
      const picker = document.getElementById("site");
      const option = Array.from(picker?.options || []).find(opt => opt.value === proposal.siteId);
      note(container,option ? t("اختر منشأة المقترح من قائمة المنشآت المسندة.","Select the proposed facility from your assigned facilities.") :
        t("منشأة المقترح غير متاحة لهذا الحساب.","The proposed facility is unavailable to this account."));
      if (option) {
        const choose = document.createElement("button");
        choose.type = "button"; choose.textContent = option.textContent;
        choose.onclick = () => { picker.value = option.value; picker.dispatchEvent(new Event("change",{bubbles:true})); };
        container.append(choose);
      }
      return;
    }
    if (!board.can_manage) {
      note(container,t("تتطلب مراجعة خطة الصيانة صلاحية إدارة المنشأة.","Reviewing a maintenance plan requires facility management access."));
      return;
    }
    if (!board.assets.length) {
      note(container,t("لا يوجد أصل متاح لربط المقترح به في هذه المنشأة.","No authorized asset is available for this proposal."));
      return;
    }
    const label = document.createElement("label"), picker = document.createElement("select");
    label.textContent = t("اختر أصلًا لمراجعة مقترح الصيانة","Choose an asset to review the maintenance proposal");
    picker.append(new Option(t("اختر الأصل","Select asset"),""));
    for (const asset of board.assets) picker.append(new Option([asset.asset_code,asset.name].join(" · "),asset.id));
    picker.onchange = () => {
      if (!board.assets.some(a => a.id === picker.value)) return;
      openAsset(picker.value);
      const plan = document.querySelector("#cycle-body .cycle-asset .asset-plan");
      if (plan) { plan.open = true; plan.querySelector("[data-apply-proposal]")?.focus(); }
    };
    label.append(picker);container.append(label);
  }
  function attach(form, board, site, asset, fields) {
    const proposal = current();
    if (!proposal || !board.can_manage || proposal.siteId !== site || !board.assets.some(a => a.id === asset.id)) return null;
    const controls = document.createElement("div"), apply = document.createElement("button");
    apply.type = "button";
    apply.dataset.applyProposal = "";
    apply.textContent = t("استخدام المقترح لهذا الأصل","Use proposal for this asset") + " · " + asset.asset_code;
    const status = note(controls,"");
    controls.append(apply);form.prepend(controls);
    const confirmation = document.createElement("input"), confirmationLabel = document.createElement("label");
    confirmation.type = "checkbox";
    confirmationLabel.append(confirmation, document.createTextNode(t("راجعت الأصل والدورية والموعد ومرجعها.","I reviewed the asset, cadence, due date and source.")));
    let id;
    apply.onclick = async () => {
      apply.disabled = true;
      try {
        const candidate = await planId(site,asset.id,proposal.sourceKey);
        if (!form.isConnected || document.getElementById("site").value !== site) return;
        if (board.plans.some(plan => plan.asset_id === asset.id && (plan.id === candidate ||
          (plan.task?.trim() === proposal.task.trim() && plan.period_count === proposal.count && plan.period_unit === proposal.unit)))) {
          status.textContent = t("توجد خطة مطابقة لهذا الأصل. راجع سجل الخطط.","A matching plan exists for this asset. Review the plan register.");
          return;
        }
        id = candidate;
        fields.task.value = proposal.task; fields.count.value = proposal.count;
        fields.unit.value = proposal.unit; fields.first.value = proposal.due;
        if (typeof proposal.sourceLabel === "string" && proposal.sourceLabel.trim().length >= 3 &&
            proposal.sourceLabel.trim().length <= 500) fields.source.value = proposal.sourceLabel.trim();
        const reference = proposal.sourceDate;
        const refDate = new Date(reference + "T00:00:00Z");
        if (/^\d{4}-\d{2}-\d{2}$/.test(reference) && Number.isFinite(refDate.getTime()) &&
            refDate.toISOString().startsWith(reference) && reference <= board.today) fields.sourceDate.value = reference;
        confirmation.required = true;
        controls.append(confirmationLabel);
        status.textContent = t("راجع الموعد ومرجع الدورية وتاريخه، ثم أكّد البيانات لحفظ الخطة.","Review the due date, cadence source and source date, then confirm before saving.");
        fields.first.focus();
      } catch { apply.disabled = false; status.textContent = t("تعذّر تجهيز المقترح. أعد المحاولة.","The proposal could not be prepared. Try again."); }
    };
    return {
      get id(){ return id; },
      check(){
        if (id && !confirmation.checked) throw Error(t("أكّد مراجعة بيانات الخطة أولاً.","Confirm the plan details first."));
        if (id && (document.getElementById("site").value !== site || current()?.sourceKey !== proposal.sourceKey ||
            current()?.siteId !== site)) throw Error(t("أعد فتح المقترح للمنشأة المحددة.","Reopen the proposal for the selected facility."));
      },
      complete(){
        if (!id || current()?.sourceKey !== proposal.sourceKey || current()?.siteId !== site) return;
        sessionStorage.removeItem(key);
        const url = new URL(location.href);url.searchParams.delete("proposal");history.replaceState(null,"",url);
      }
    };
  }
  window.OsoulPlanReview = Object.freeze({notice,attach,planId});
})();
