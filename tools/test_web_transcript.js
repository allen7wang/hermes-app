/* Exercise the existing full download in a fresh Chrome profile. */
"use strict";

async function checkFullTranscript() {
  await fill("#formURL", gateway);
  await fill("#formKey", "mock-key");
  await click("form[data-form=connection] [type=submit]");
  await navigateSession("s_release");
  await fetch("/__offline__", { method: "POST" });
  const before = await proxyCount();
  await click('[data-menu=chat]');
  await click('[data-act=conv-download]');
  check(await proxyCount() === before, "full download made a gateway request");
  return { passed: ["original whole-session export works offline from chat menu"] };
}

checkFullTranscript().catch(error => ({ error: error.stack || String(error) })).then(result =>
  fetch("/__result__", { method: "POST", body: JSON.stringify(result) }));
